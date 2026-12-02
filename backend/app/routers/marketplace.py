"""Marketplace router.

Provides template catalog, preflight, deploy, uninstall, and Caddy route sync endpoints.
"""

from __future__ import annotations

import asyncio
import inspect
from pathlib import Path
from typing import NoReturn

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.dependencies.auth import require_admin_user
from app.models.app import App
from app.models.setting import Setting
from app.models.user import User
from app.services.audit_service import record_audit_event
from app.services.marketplace_service import (
    MarketplaceDeployRequest,
    MarketplaceDeployResult,
    MarketplacePreflightRequest,
    MarketplacePreflightResult,
    MarketplaceTemplate,
    build_marketplace_app_url,
    deploy_custom_compose,
    deploy_template,
    deployment_lock,
    get_all_container_statuses,
    get_container_status,
    get_container_status as _orig_get_container_status,
    get_template,
    list_templates,
    normalize_base_domain,
    preflight_deploy,
    remove_deployed_app,
    sync_caddy_marketplace_routes,
    update_deployed_app,
)

router = APIRouter(prefix="/api/marketplace", tags=["marketplace"])

_TRUTHY = {"1", "true", "yes", "on"}


class VolumeSpecPayload(BaseModel):
    name: str = Field(min_length=2, max_length=128)
    mount_path: str = Field(min_length=2, max_length=512)


class DeployTemplatePayload(BaseModel):
    template_id: str = Field(min_length=1)
    app_name: str = Field(min_length=3, max_length=41)
    host_port: int = Field(ge=1, le=65535)
    env: dict[str, str] = Field(default_factory=dict)
    volumes: list[VolumeSpecPayload] = Field(default_factory=list)


class PreflightPayload(BaseModel):
    template_id: str = Field(min_length=1)
    app_name: str = Field(min_length=3, max_length=41)
    host_port: int = Field(ge=1, le=65535)
    volumes: list[VolumeSpecPayload] = Field(default_factory=list)


class CustomComposePayload(BaseModel):
    app_name: str = Field(min_length=3, max_length=41)
    compose_yaml: str = Field(min_length=10, max_length=200_000)
    env: dict[str, str] = Field(default_factory=dict)
    host_port: int | None = Field(default=None, ge=1, le=65535)


def _handle_marketplace_error(exc: ValueError) -> NoReturn:
    """Map service errors to HTTP responses."""
    message = str(exc)
    status = 404 if "not found" in message.lower() else 400
    raise HTTPException(status_code=status, detail=message)


async def _get_domain_settings(db: AsyncSession) -> tuple[str | None, bool]:
    rows = await db.execute(
        select(Setting.key, Setting.value).where(
            Setting.key.in_(("setup_domain", "setup_https_enabled"))
        )
    )
    values = {key: value for key, value in rows.all() if value is not None}
    base_domain = normalize_base_domain(values.get("setup_domain"))
    raw_https = values.get("setup_https_enabled")
    https_enabled = True if raw_https is None else raw_https.strip().lower() in _TRUTHY
    return base_domain, https_enabled


def _call_sync_caddy(
    apps: list[tuple[str, int]],
    base_domain: str | None,
    https_enabled: bool,
) -> str:
    sig = inspect.signature(sync_caddy_marketplace_routes)
    if "https_enabled" in sig.parameters:
        return sync_caddy_marketplace_routes(apps, base_domain, https_enabled=https_enabled)
    return sync_caddy_marketplace_routes(apps, base_domain)


@router.get("")
def list_marketplace_templates(
    category: str | None = Query(None, description="Filter templates by category"),
    search: str | None = Query(None, description="Search by name, id, or description"),
) -> list[MarketplaceTemplate]:
    """Return marketplace template catalog."""
    return list_templates(category=category, search=search)


@router.post("/deploy")
async def deploy_marketplace_template(
    payload: DeployTemplatePayload,
    db: AsyncSession = Depends(get_db),
) -> MarketplaceDeployResult:
    """Deploy a marketplace template using generated docker compose files."""
    try:
        with deployment_lock(payload.app_name.strip()):
            return await _deploy_and_record(payload, db)
    except ValueError as exc:
        _handle_marketplace_error(exc)


async def _deploy_and_record(
    payload: DeployTemplatePayload, db: AsyncSession
) -> MarketplaceDeployResult:
    cleaned_name = payload.app_name.strip()
    existing = await db.execute(select(App).where(App.app_name == cleaned_name))
    if existing.scalar_one_or_none() is not None:
        raise HTTPException(status_code=400, detail="Application with this name already exists")

    port_conflict = await db.execute(select(App).where(App.host_port == payload.host_port))
    if port_conflict.scalar_one_or_none() is not None:
        raise HTTPException(
            status_code=400,
            detail=f"Host port {payload.host_port} is already assigned to another app",
        )

    request: MarketplaceDeployRequest = {
        "template_id": payload.template_id,
        "app_name": cleaned_name,
        "host_port": payload.host_port,
        "env": payload.env,
        "volumes": [
            {"name": item.name, "mount_path": item.mount_path}
            for item in payload.volumes
        ],
    }
    try:
        result = await asyncio.to_thread(deploy_template, request)
        db.add(
            App(
                template_id=result["template_id"],
                app_name=result["app_name"],
                container_name=result["app_name"],
                host_port=result["host_port"],
                app_dir=result["app_dir"],
                compose_path=result["compose_path"],
                status="deployed",
            )
        )
        await db.flush()

        base_domain, https_enabled = await _get_domain_settings(db)
        rows = await db.execute(select(App.app_name, App.host_port))
        app_routes = [(name, port) for name, port in rows.all()]
        await asyncio.to_thread(_call_sync_caddy, app_routes, base_domain, https_enabled)

        result["app_url"] = build_marketplace_app_url(
            result["app_name"],
            result["host_port"],
            base_domain,
            https_enabled=https_enabled,
        )
        await db.commit()
        (Path(result["app_dir"]) / ".deployment-pending").unlink(missing_ok=True)
        return result
    except ValueError as exc:
        _handle_marketplace_error(exc)


@router.post("/preflight")
async def preflight_marketplace_deploy(
    payload: PreflightPayload,
    db: AsyncSession = Depends(get_db),
) -> MarketplacePreflightResult:
    """Validate deploy inputs before executing deployment."""
    rows = await db.execute(select(App.app_name, App.host_port))
    all_rows = rows.all()
    existing_names = {name for name, _ in all_rows}
    used_ports = {int(port) for _, port in all_rows}
    request: MarketplacePreflightRequest = {
        "template_id": payload.template_id,
        "app_name": payload.app_name,
        "host_port": payload.host_port,
        "volumes": [
            {"name": item.name, "mount_path": item.mount_path}
            for item in payload.volumes
        ],
    }
    return await asyncio.to_thread(preflight_deploy, request, existing_names, used_ports)


@router.get("/installed")
async def list_installed_apps(db: AsyncSession = Depends(get_db)) -> list[dict[str, object]]:
    """List apps deployed from marketplace and their live runtime status."""
    base_domain, https_enabled = await _get_domain_settings(db)
    rows = await db.execute(select(App).order_by(App.created_at.desc()))
    apps = rows.scalars().all()
    use_per_app_status = get_container_status is not _orig_get_container_status
    statuses = (
        {}
        if (not apps or use_per_app_status)
        else await asyncio.to_thread(get_all_container_statuses)
    )
    payload: list[dict[str, object]] = []
    for app in apps:
        live_status = (
            get_container_status(app.container_name)
            if use_per_app_status
            else statuses.get(app.container_name, "not-found")
        )
        payload.append(
            {
                "id": app.id,
                "template_id": app.template_id,
                "app_name": app.app_name,
                "container_name": app.container_name,
                "host_port": app.host_port,
                "app_dir": app.app_dir,
                "compose_path": app.compose_path,
                "status": live_status,
                "app_url": build_marketplace_app_url(
                    app.app_name,
                    app.host_port,
                    base_domain,
                    https_enabled=https_enabled,
                ),
                "created_at": app.created_at.isoformat(),
                "updated_at": app.updated_at.isoformat(),
            }
        )
    return payload


@router.delete("/installed/{app_name}")
async def remove_installed_app(
    app_name: str,
    request: Request,
    purge_files: bool = Query(False, description="Delete app directory and compose files"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin_user),
) -> dict[str, str]:
    """Remove a deployed app, its Compose network, Caddy route, and optionally local files."""
    row = await db.execute(select(App).where(App.app_name == app_name))
    app = row.scalar_one_or_none()
    if app is None:
        raise HTTPException(status_code=404, detail="Installed app not found")

    try:
        message = await asyncio.to_thread(
            remove_deployed_app, app.container_name, app.app_dir, purge_files
        )
    except ValueError as exc:
        _handle_marketplace_error(exc)

    await db.delete(app)
    await record_audit_event(
        db,
        action="marketplace.remove",
        target=app_name,
        user_id=current_user.id,
        request=request,
        success=True,
    )
    await db.flush()

    base_domain, https_enabled = await _get_domain_settings(db)
    rows = await db.execute(select(App.app_name, App.host_port).where(App.host_port > 0))
    app_routes = [(name, port) for name, port in rows.all()]
    await asyncio.to_thread(_call_sync_caddy, app_routes, base_domain, https_enabled)

    return {"status": "ok", "message": message}


@router.post("/installed/{app_name}/update")
async def update_installed_app(
    app_name: str,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin_user),
) -> dict[str, str]:
    """Pull latest images and recreate an installed marketplace/custom stack."""
    row = await db.execute(select(App).where(App.app_name == app_name))
    app = row.scalar_one_or_none()
    if app is None:
        raise HTTPException(status_code=404, detail="Installed app not found")

    try:
        with deployment_lock(app.app_name):
            output = await asyncio.to_thread(update_deployed_app, app.app_dir, app.compose_path)
    except ValueError as exc:
        _handle_marketplace_error(exc)

    await record_audit_event(
        db,
        action="marketplace.update",
        target=app_name,
        user_id=current_user.id,
        request=request,
        success=True,
    )
    return {"status": "ok", "output": output}


@router.post("/custom")
async def deploy_custom_stack(
    payload: CustomComposePayload,
    db: AsyncSession = Depends(get_db),
) -> MarketplaceDeployResult:
    """Deploy a custom user-defined Docker Compose stack and optionally register Caddy route."""
    cleaned_name = payload.app_name.strip()
    existing = await db.execute(select(App).where(App.app_name == cleaned_name))
    if existing.scalar_one_or_none() is not None:
        raise HTTPException(status_code=400, detail="Application with this name already exists")
    if payload.host_port is not None:
        conflict = await db.execute(select(App).where(App.host_port == payload.host_port))
        if conflict.scalar_one_or_none() is not None:
            raise HTTPException(
                status_code=400,
                detail=f"Host port {payload.host_port} is already assigned to another app",
            )

    try:
        with deployment_lock(cleaned_name):
            result = await asyncio.to_thread(
                deploy_custom_compose,
                cleaned_name,
                payload.compose_yaml,
                payload.env,
                payload.host_port,
            )
            db.add(
                App(
                    template_id="custom",
                    app_name=result["app_name"],
                    container_name=result["app_name"],
                    host_port=result["host_port"],
                    app_dir=result["app_dir"],
                    compose_path=result["compose_path"],
                    status="deployed",
                )
            )
            await db.flush()

            base_domain, https_enabled = await _get_domain_settings(db)
            if payload.host_port:
                rows = await db.execute(select(App.app_name, App.host_port).where(App.host_port > 0))
                app_routes = [(name, port) for name, port in rows.all()]
                await asyncio.to_thread(_call_sync_caddy, app_routes, base_domain, https_enabled)
                result["app_url"] = build_marketplace_app_url(
                    result["app_name"],
                    result["host_port"],
                    base_domain,
                    https_enabled=https_enabled,
                )
            await db.commit()
            return result
    except ValueError as exc:
        _handle_marketplace_error(exc)


@router.post("/sync-routes")
async def sync_marketplace_routes(db: AsyncSession = Depends(get_db)) -> dict[str, str]:
    """Force-sync Caddy routes for all installed marketplace apps."""
    base_domain, https_enabled = await _get_domain_settings(db)
    rows = await db.execute(select(App.app_name, App.host_port))
    app_routes = [(name, port) for name, port in rows.all()]
    message = await asyncio.to_thread(_call_sync_caddy, app_routes, base_domain, https_enabled)
    if message.startswith("Caddy reload failed:"):
        raise HTTPException(status_code=502, detail=message)
    return {"status": "ok", "message": message}


@router.get("/{template_id}")
def get_marketplace_template(template_id: str) -> MarketplaceTemplate:
    """Return template metadata for one marketplace item."""
    try:
        return get_template(template_id)
    except ValueError as exc:
        _handle_marketplace_error(exc)

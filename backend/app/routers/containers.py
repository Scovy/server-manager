"""Container management router.

Provides lifecycle actions, stats, logs, exec terminal, and compose/env endpoints.
"""

from __future__ import annotations

import asyncio
from typing import Any

from docker.errors import DockerException
from fastapi import APIRouter, Depends, HTTPException, Query, Request, WebSocket
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models.app import App
from app.routers._errors import open_docker_service, raise_service_http_error
from app.routers.container_streams import (
    build_log_stream_response,
    handle_ws_exec_container,
)
from app.services.caddy_routes import sync_caddy_marketplace_routes
from app.services.docker_service import DockerService, parse_env_payload
from app.services.marketplace_service import _cleanup_compose_network
from app.services.settings_store import load_domain_settings

router = APIRouter(prefix="/api/containers", tags=["containers"])
streams = APIRouter(prefix="/api/containers")


class ComposeUpdatePayload(BaseModel):
    content: str = Field(..., min_length=1)


def _open_docker_service() -> DockerService:
    try:
        return DockerService()
    except DockerException as exc:
        raise HTTPException(status_code=503, detail=f"Docker unavailable: {exc}") from exc


@router.get("")
def list_containers(
    all: bool = Query(True, description="Include stopped containers"),
) -> list[dict[str, Any]]:
    with open_docker_service(DockerService, catch_all_as_unavailable=True) as service:
        return service.list_containers(all_containers=all)


@router.get("/{container_id}")
def get_container(container_id: str) -> dict[str, Any]:
    with open_docker_service(DockerService) as service:
        return service.get_container(container_id)


@router.post("/{container_id}/start")
def start_container(container_id: str) -> dict[str, str]:
    with open_docker_service(DockerService) as service:
        service.start(container_id)
        return {"status": "ok", "message": "Container started"}


@router.post("/{container_id}/stop")
def stop_container(container_id: str) -> dict[str, str]:
    with open_docker_service(DockerService) as service:
        service.stop(container_id)
        return {"status": "ok", "message": "Container stopped"}


@router.post("/{container_id}/restart")
def restart_container(container_id: str) -> dict[str, str]:
    with open_docker_service(DockerService) as service:
        service.restart(container_id)
        return {"status": "ok", "message": "Container restarted"}


@router.post("/{container_id}/kill")
def kill_container(container_id: str) -> dict[str, str]:
    with open_docker_service(DockerService) as service:
        service.kill(container_id)
        return {"status": "ok", "message": "Container killed"}


@router.delete("/{container_id}")
async def remove_container(
    container_id: str,
    volumes: bool = Query(False, description="Remove attached anonymous volumes"),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    def _inspect_and_remove() -> tuple[str | None, str | None]:
        service = _open_docker_service()
        container_name: str | None = None
        compose_project: str | None = None
        try:
            try:
                details = service.get_container(container_id)
                container_name = str(details.get("name") or "") or None
                labels = details.get("labels") or {}
                if labels.get("com.homelab.managed") == "true":
                    compose_project = str(
                        labels.get("com.docker.compose.project")
                        or (
                            f"homelab-{labels['com.homelab.installation']}"
                            if labels.get("com.homelab.installation")
                            else ""
                        )
                    ) or None
            except ValueError:
                pass

            service.remove(container_id, remove_volumes=volumes)
            if compose_project and service.client is not None:
                _cleanup_compose_network(service.client, compose_project)
            return container_name, compose_project
        finally:
            service.close()

    try:
        removed_name, _ = await asyncio.to_thread(_inspect_and_remove)
    except ValueError as exc:
        raise_service_http_error(exc)
    except DockerException as exc:
        raise HTTPException(status_code=503, detail=f"Docker unavailable: {exc}") from exc

    # If the deleted container belonged to a Marketplace app, remove its DB record
    # and re-sync Caddy so no orphaned subdomain route remains returning 502.
    if removed_name:
        app_row = await db.execute(
            select(App).where(
                (App.container_name == removed_name) | (App.app_name == removed_name)
            )
        )
        matched_app = app_row.scalar_one_or_none()
        if matched_app is not None:
            await db.delete(matched_app)
            await db.flush()
            base_domain, https_enabled = await load_domain_settings(db)
            remaining = await db.execute(select(App.app_name, App.host_port))
            routes = [(name, port) for name, port in remaining.all()]
            await asyncio.to_thread(
                sync_caddy_marketplace_routes,
                routes,
                base_domain,
                https_enabled=https_enabled,
            )

    return {"status": "ok", "message": "Container removed"}


@router.get("/{container_id}/stats")
def get_container_stats(container_id: str) -> dict[str, Any]:
    with open_docker_service(DockerService) as service:
        return service.get_stats(container_id)


@router.get("/{container_id}/logs")
async def stream_logs(
    request: Request,
    container_id: str,
    tail: int = Query(200, ge=1, le=2000),
) -> StreamingResponse:
    """SSE log stream using Docker's native follow mode with clean disconnect teardown."""
    return build_log_stream_response(request, container_id, tail, DockerService)


@router.get("/{container_id}/compose")
def get_compose(container_id: str) -> dict[str, str]:
    with open_docker_service(DockerService) as service:
        path, content = service.get_compose(container_id)
        return {"path": path, "content": content}


@router.put("/{container_id}/compose")
def update_compose(container_id: str, payload: ComposeUpdatePayload) -> dict[str, str]:
    with open_docker_service(DockerService) as service:
        path = service.update_compose(container_id, payload.content)
        return {"status": "ok", "path": path}


@router.post("/{container_id}/apply")
def apply_compose_changes(container_id: str) -> dict[str, str]:
    """Apply compose/env edits by recreating compose services."""
    with open_docker_service(DockerService) as service:
        return service.apply_compose(container_id)


@router.post("/{container_id}/update")
def update_compose_stack(container_id: str) -> dict[str, str]:
    """Pull latest container images and recreate compose services."""
    with open_docker_service(DockerService) as service:
        return service.update_compose_stack(container_id)


@router.get("/{container_id}/env")
def get_env(
    container_id: str,
    format: str = Query("map", pattern="^(map|text)$"),
) -> dict[str, Any]:
    with open_docker_service(DockerService) as service:
        if format == "text":
            return {"content": service.get_env_file(container_id)}
        return {"env": service.get_env(container_id)}


@router.put("/{container_id}/env")
def update_env(container_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    with open_docker_service(DockerService) as service:
        env_data = payload.get("env")
        if isinstance(env_data, str):
            env_data = parse_env_payload(env_data)
        if not isinstance(env_data, dict):
            raise HTTPException(status_code=400, detail="Payload must include env map or text")
        updated = service.update_env(container_id, {str(k): str(v) for k, v in env_data.items()})
        return {"status": "ok", "env": updated}


@streams.websocket("/{container_id}/exec")
async def ws_exec_container(
    websocket: WebSocket,
    container_id: str,
    cmd: str = Query("/bin/sh"),
) -> None:
    """Interactive WebSocket terminal attached to a container exec session."""
    await handle_ws_exec_container(websocket, container_id, cmd, DockerService)

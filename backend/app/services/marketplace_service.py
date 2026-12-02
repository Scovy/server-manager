"""Marketplace service for application deployment, preflight, and lifecycle operations."""

from __future__ import annotations

import hashlib
import json
import re
import socket
import sqlite3
import subprocess
from collections.abc import Iterator
from contextlib import closing, contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4

import docker

from app.config import settings
from app.services.caddy_routes import (
    _put_text_file_in_container,
    build_marketplace_app_url,
)
from app.services.caddy_routes import (
    sync_caddy_marketplace_routes as _sync_caddy_routes,
)
from app.services.domain_utils import is_local_target, normalize_base_domain
from app.services.marketplace_catalog import (
    _TEMPLATES,
    APP_NAME_PATTERN,
    VOLUME_NAME_PATTERN,
    MarketplaceDeployRequest,
    MarketplaceDeployResult,
    MarketplacePreflightRequest,
    MarketplacePreflightResult,
    MarketplaceTemplate,
    MarketplaceVolumeSpec,
    get_template,
    list_templates,
)
from app.services.marketplace_runtime import (
    _cleanup_compose_network,
    _deploy_with_docker_sdk,
    deploy_custom_compose,
    get_all_container_statuses,
    get_container_status,
    remove_deployed_app,
    update_deployed_app,
)

__all__ = [
    "APP_NAME_PATTERN",
    "ENV_FILE_REFERENCE",
    "MarketplaceDeployRequest",
    "MarketplaceDeployResult",
    "MarketplacePreflightRequest",
    "MarketplacePreflightResult",
    "MarketplaceTemplate",
    "MarketplaceVolumeSpec",
    "VOLUME_NAME_PATTERN",
    "_TEMPLATES",
    "_cleanup_compose_network",
    "_deploy_with_docker_sdk",
    "_put_text_file_in_container",
    "build_marketplace_app_url",
    "deploy_custom_compose",
    "deploy_template",
    "deployment_lock",
    "get_all_container_statuses",
    "get_container_status",
    "get_template",
    "is_local_target",
    "is_port_available",
    "list_templates",
    "normalize_base_domain",
    "preflight_deploy",
    "remove_deployed_app",
    "sync_caddy_marketplace_routes",
    "update_deployed_app",
]


def _docker_published_host_ports() -> set[int]:
    """Collect host TCP ports published by existing Docker containers."""
    used: set[int] = set()
    client = None
    try:
        client = docker.from_env()
        for container in client.containers.list(all=True):
            attrs = getattr(container, "attrs", None) or {}
            bindings = (attrs.get("HostConfig") or {}).get("PortBindings") or {}
            net_ports = (attrs.get("NetworkSettings") or {}).get("Ports") or {}
            for port_map in (bindings, net_ports):
                if not isinstance(port_map, dict):
                    continue
                for entries in port_map.values():
                    if not isinstance(entries, list):
                        continue
                    for entry in entries:
                        raw = (entry or {}).get("HostPort")
                        if raw and str(raw).isdigit():
                            used.add(int(raw))
    except Exception:
        pass
    finally:
        if client is not None:
            try:
                client.close()
            except Exception:
                pass
    return used


def is_port_available(port: int) -> bool:
    """Check whether a host port is available across Docker containers and local sockets."""
    if port < 1 or port > 65535:
        return False

    if port in _docker_published_host_ports():
        return False

    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            sock.bind(("0.0.0.0", port))
        except OSError:
            return False
    return True


# Service-level env_file entry the generated compose files use. `format: raw`
# loads .env with the `docker run --env-file` parser: values pass verbatim.
# The default parser interpolates $VAR (leaking host settings), strips
# surrounding quotes and cuts " #" comments — verified on Compose v2.36.2.
# Requires Compose v2.29+; the bundled docker:28-cli image ships v2.36.2.
ENV_FILE_REFERENCE = "    env_file:\n      - path: .env\n        format: raw"


def _render_compose(
    template: MarketplaceTemplate,
    app_name: str,
    host_port: int,
    env: dict[str, str],
    volumes: list[MarketplaceVolumeSpec],
    installation: str,
) -> str:
    default_binds = list(template.get("default_binds") or [])
    lines = [
        f"name: homelab-{installation}",
        "services:",
        f"  {app_name}:",
        f"    image: {template['image']}",
        f"    container_name: {app_name}",
        "    restart: unless-stopped",
        "    labels:",
        '      com.homelab.managed: "true"',
        f'      com.homelab.compose-project: "{app_name}"',
        f'      com.homelab.template: "{template["id"]}"',
        f'      com.homelab.installation: "{installation}"',
        "    ports:",
        f'      - "{host_port}:{template["container_port"]}"',
        # Always wire .env so later edits from the Containers UI take effect even
        # for templates whose default_env is empty.
        ENV_FILE_REFERENCE,
    ]

    if volumes or default_binds:
        lines.append("    volumes:")
        for bind in default_binds:
            lines.append(f'      - "{bind}"')
        for item in volumes:
            lines.append(f'      - "{item["name"]}:{item["mount_path"]}"')

    if volumes:
        lines.append("")
        lines.append("volumes:")
        for item in volumes:
            lines.append(f"  {item['name']}:")
            lines.append(f"    name: {item['name']}")

    return "\n".join(lines) + "\n"


def _validate_volume_specs(volumes: list[MarketplaceVolumeSpec]) -> None:
    names_seen: set[str] = set()
    mount_paths_seen: set[str] = set()

    for item in volumes:
        name = item["name"].strip()
        mount_path = item["mount_path"].strip()

        if not VOLUME_NAME_PATTERN.fullmatch(name):
            raise ValueError(
                "Volume name must be 2-128 chars and contain only letters, numbers, ., _, -"
            )

        if not mount_path.startswith("/") or " " in mount_path:
            raise ValueError("Volume mount path must be an absolute path without spaces")

        lowered_name = name.lower()
        if lowered_name in names_seen:
            raise ValueError("Duplicate volume names are not allowed")
        names_seen.add(lowered_name)

        if mount_path in mount_paths_seen:
            raise ValueError("Duplicate volume mount paths are not allowed")
        mount_paths_seen.add(mount_path)


def _validate_deploy_request(request: MarketplaceDeployRequest) -> None:
    app_name = request["app_name"].strip()
    if not APP_NAME_PATTERN.fullmatch(app_name):
        raise ValueError(
            "App name must be 3-41 lowercase letters, numbers, or hyphens (DNS-safe)"
        )

    if request["host_port"] < 1 or request["host_port"] > 65535:
        raise ValueError("Host port must be between 1 and 65535")

    for key in request["env"]:
        if not key or "=" in key or " " in key or "\n" in key or "\r" in key:
            raise ValueError(f"Invalid env key: {key}")

    _validate_volume_specs(request["volumes"])


@contextmanager
def deployment_lock(name: str) -> Iterator[None]:
    if not APP_NAME_PATTERN.fullmatch(name):
        raise ValueError("Invalid application name")
    locks = Path(settings.MARKETPLACE_APPS_DIR).resolve() / ".locks"
    locks.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(locks / f"{name}.sqlite", timeout=0)) as lock:
        try:
            lock.execute("BEGIN EXCLUSIVE")
        except sqlite3.OperationalError as exc:
            raise ValueError("Deployment already in progress") from exc
        yield


def _read_pending(directory: Path) -> dict[str, str | int]:
    marker = directory / ".deployment-pending"
    if directory.is_symlink() or not marker.is_file() or marker.is_symlink():
        return {}
    try:
        value = json.loads(marker.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    if not isinstance(value, dict) or not re.fullmatch("[0-9a-f]{32}", str(value.get("id"))):
        return {}
    return dict(value)


def preflight_deploy(
    request: MarketplacePreflightRequest,
    existing_app_names: set[str],
    used_ports: set[int] | None = None,
) -> MarketplacePreflightResult:
    """Validate deploy payload before running deployment actions."""
    errors: list[str] = []

    try:
        get_template(request["template_id"])
    except ValueError:
        errors.append("Template not found")

    app_name = request["app_name"].strip()
    if not APP_NAME_PATTERN.fullmatch(app_name):
        errors.append(
            "App name must be 3-41 lowercase letters, numbers, or hyphens (DNS-safe)"
        )

    if app_name in existing_app_names:
        errors.append("Application with this name already exists")

    app_dir = Path(settings.MARKETPLACE_APPS_DIR).expanduser().resolve() / app_name
    pending = _read_pending(app_dir) if APP_NAME_PATTERN.fullmatch(app_name) else {}
    retry = pending.get("template") == request["template_id"] and (
        pending.get("port") == request["host_port"]
    )
    if app_name and app_dir.exists() and not retry:
        errors.append("App directory already exists on disk")

    host_port = request["host_port"]
    if host_port < 1 or host_port > 65535:
        errors.append("Host port must be between 1 and 65535")
    elif not retry and (
        (used_ports and host_port in used_ports) or not is_port_available(host_port)
    ):
        errors.append(f"Host port {host_port} is already in use")

    try:
        _validate_volume_specs(request["volumes"])
    except ValueError as exc:
        errors.append(str(exc))

    return {
        "valid": len(errors) == 0,
        "errors": errors,
    }


def deploy_template(request: MarketplaceDeployRequest) -> MarketplaceDeployResult:
    """Deploy a marketplace template using docker compose.

    Creates compose and env files in app directory and runs docker compose up.
    """
    _validate_deploy_request(request)

    template = get_template(request["template_id"])
    app_name = request["app_name"].strip()
    host_port = request["host_port"]
    env = {**template["default_env"], **request["env"]}
    volumes: list[MarketplaceVolumeSpec] = []
    for item in request["volumes"]:
        volumes.append(
            {
                "name": item["name"].strip(),
                "mount_path": item["mount_path"].strip(),
            }
        )

    apps_dir = Path(settings.MARKETPLACE_APPS_DIR).expanduser().resolve()
    app_dir = apps_dir / app_name
    compose_path = app_dir / "docker-compose.yml"
    env_path = app_dir / ".env"

    fingerprint = hashlib.sha256(json.dumps(request, sort_keys=True).encode()).hexdigest()
    if app_dir.exists():
        pending = _read_pending(app_dir)
        if not pending:
            raise ValueError("Application with this name already exists")
        if pending.get("request") != fingerprint:
            raise ValueError("Retry the pending installation with its original settings")
        installation = str(pending["id"])
    else:
        if not is_port_available(host_port):
            raise ValueError(f"Host port {host_port} is already in use")
        installation = uuid4().hex
        apps_dir.mkdir(parents=True, exist_ok=True)
        with TemporaryDirectory(dir=apps_dir, prefix=".deploy-") as staging:
            staged = Path(staging) / app_name
            staged.mkdir()
            (staged / compose_path.name).write_text(
                _render_compose(template, app_name, host_port, env, volumes, installation),
                encoding="utf-8",
            )
            (staged / env_path.name).write_text(
                "".join(f"{k}={v}\n" for k, v in sorted(env.items())), encoding="utf-8"
            )
            (staged / ".deployment-pending").write_text(
                json.dumps(
                    {
                        "id": installation,
                        "request": fingerprint,
                        "template": request["template_id"],
                        "port": host_port,
                    }
                ),
                encoding="utf-8",
            )
            staged.rename(app_dir)

    output = ""
    try:
        proc = subprocess.run(
            ["docker", "compose", "-f", str(compose_path), "up", "-d"],
            cwd=str(app_dir),
            capture_output=True,
            text=True,
            timeout=180,
            check=False,
        )
        if proc.returncode != 0:
            stderr = proc.stderr.strip() or proc.stdout.strip() or "Unknown docker compose error"
            raise ValueError(f"Deploy failed: {stderr}")
        output = proc.stdout.strip() or "Deployment completed successfully"
    except OSError as exc:
        # In containerized backend deployments the docker CLI binary may be absent.
        # Fall back to Docker SDK over /var/run/docker.sock.
        if exc.errno != 2:
            raise ValueError(f"Failed to run docker compose: {exc}") from exc
        output = _deploy_with_docker_sdk(template, app_name, host_port, env, volumes, installation)
    except subprocess.TimeoutExpired as exc:
        raise ValueError("docker compose deploy timed out") from exc

    return {
        "status": "ok",
        "template_id": template["id"],
        "app_name": app_name,
        "host_port": host_port,
        "app_dir": str(app_dir),
        "compose_path": str(compose_path),
        "app_url": f"http://127.0.0.1:{host_port}",
        "output": output,
    }



def sync_caddy_marketplace_routes(
    apps: list[tuple[str, int]],
    base_domain: str | None,
    *,
    https_enabled: bool = True,
) -> str:
    """Sync marketplace app routes into Caddy using this module's docker client factory."""
    return _sync_caddy_routes(
        apps,
        base_domain,
        https_enabled=https_enabled,
        docker_client_factory=docker.from_env,
    )

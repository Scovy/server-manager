"""Caddy route generation and live reload helpers for installed applications."""

from __future__ import annotations

import tarfile
from collections.abc import Callable
from io import BytesIO
from pathlib import Path
from typing import Any

import docker
from docker.errors import DockerException

from app.config import settings
from app.services.domain_utils import is_local_target, normalize_base_domain


def build_marketplace_app_url(
    app_name: str,
    host_port: int,
    base_domain: str | None,
    *,
    https_enabled: bool = True,
) -> str:
    """Build preferred app URL: subdomain when domain is configured, else host port URL."""
    normalized = normalize_base_domain(base_domain)
    if normalized:
        scheme = "https" if https_enabled else "http"
        return f"{scheme}://{app_name}.{normalized}"
    return f"http://127.0.0.1:{host_port}"


def _put_text_file_in_container(
    container: Any,
    path: str,
    content: str,
) -> None:
    """Write a UTF-8 text file into a running container using tar archive upload."""
    target = Path(path)
    parent = str(target.parent)
    tar_stream = BytesIO()

    data = content.encode("utf-8")
    info = tarfile.TarInfo(name=target.name)
    info.size = len(data)
    info.mode = 0o644

    with tarfile.open(fileobj=tar_stream, mode="w") as tar:
        tar.addfile(info, BytesIO(data))

    tar_stream.seek(0)
    container.put_archive(parent, tar_stream.read())


def sync_caddy_marketplace_routes(
    apps: list[tuple[str, int]],
    base_domain: str | None,
    *,
    https_enabled: bool = True,
    docker_client_factory: Callable[[], Any] | None = None,
) -> str:
    """Sync marketplace app routes into Caddy include file and reload Caddy.

    Returns a status message and never raises, to avoid blocking deploy/remove flows.
    """
    normalized = normalize_base_domain(base_domain)
    if not normalized:
        return "Skipped Caddy route sync (no base domain configured)"

    lines = [
        "# Auto-generated marketplace routes",
        "# Do not edit manually; managed by backend.",
    ]
    for app_name, host_port in sorted(apps, key=lambda item: item[0]):
        host = f"{app_name}.{normalized}"
        site_addr = host if https_enabled else f"http://{host}"
        lines.append(f"{site_addr} {{")
        lines.append(f"    reverse_proxy host.docker.internal:{host_port}")
        if https_enabled and is_local_target(host):
            lines.append("    tls internal")
        lines.append("    encode gzip zstd")
        lines.append("}")
        lines.append("")

    payload = "\n".join(lines).rstrip() + "\n"

    # Also persist to the mounted caddy directory on disk if present so routes
    # survive even if Caddy is momentarily stopped.
    try:
        from app.services.setup_service import _repo_root

        disk_target = _repo_root() / "caddy" / "marketplace_apps.caddy"
        if disk_target.parent.is_dir():
            disk_target.write_text(payload, encoding="utf-8")
    except Exception:
        pass

    factory = docker_client_factory or docker.from_env
    try:
        client = factory()
    except DockerException as exc:
        return f"Skipped Caddy route sync: {exc}"

    try:
        container_name = settings.CADDY_CONTAINER_NAME
        target_path = settings.CADDY_MARKETPLACE_CONFIG_PATH

        caddy = client.containers.get(container_name)
        _put_text_file_in_container(caddy, target_path, payload)

        cmd = "caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile"
        result = caddy.exec_run(["sh", "-lc", cmd])
        exit_code = result.exit_code
        if exit_code != 0:
            stderr = (result.output or b"").decode("utf-8", errors="ignore").strip()
            return f"Caddy reload failed: {stderr or 'unknown error'}"
        return "Caddy marketplace routes synced"
    except Exception as exc:
        return f"Skipped Caddy route sync: {exc}"
    finally:
        client.close()

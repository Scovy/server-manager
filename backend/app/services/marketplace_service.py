"""Marketplace service for application template catalog operations."""

from __future__ import annotations

import hashlib
import json
import re
import shutil
import socket
import sqlite3
import subprocess
import tarfile
from collections.abc import Iterator
from contextlib import closing, contextmanager
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import NotRequired, TypedDict
from uuid import uuid4

import docker
from docker.errors import APIError, DockerException, NotFound

from app.config import settings
from app.services.domain_utils import is_local_target, normalize_base_domain


class MarketplaceTemplate(TypedDict):
    """Template metadata used by marketplace list/detail endpoints."""

    id: str
    name: str
    description: str
    category: str
    image: str
    version: str
    homepage: str
    default_port: int
    container_port: int
    default_env: dict[str, str]
    default_binds: NotRequired[list[str]]


class MarketplaceDeployRequest(TypedDict):
    """Payload used to deploy a template instance."""

    template_id: str
    app_name: str
    host_port: int
    env: dict[str, str]
    volumes: list[MarketplaceVolumeSpec]


class MarketplaceDeployResult(TypedDict):
    """Deploy operation result returned to API callers."""

    status: str
    template_id: str
    app_name: str
    host_port: int
    app_dir: str
    compose_path: str
    app_url: str
    output: str


class MarketplacePreflightRequest(TypedDict):
    """Validation payload used before deploy submit."""

    template_id: str
    app_name: str
    host_port: int
    volumes: list[MarketplaceVolumeSpec]


class MarketplacePreflightResult(TypedDict):
    """Validation result returned to API callers."""

    valid: bool
    errors: list[str]


class MarketplaceVolumeSpec(TypedDict):
    """Named volume mount configuration for app deployment."""

    name: str
    mount_path: str


APP_NAME_PATTERN = re.compile(r"^[a-z0-9][a-z0-9-]{1,39}[a-z0-9]$")
IPV4_PATTERN = re.compile(r"^\d{1,3}(?:\.\d{1,3}){3}$")
VOLUME_NAME_PATTERN = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9_.-]{1,127}$")


_TEMPLATES: list[MarketplaceTemplate] = [
    {
        "id": "adguard-home",
        "name": "Adguard Home",
        "description": "Network-wide ad and tracker blocking DNS server.",
        "category": "Security",
        "image": "adguard/adguardhome:latest",
        "version": "latest",
        "homepage": "https://adguard.com/adguard-home/overview.html",
        "default_port": 3002,
        "container_port": 3000,
        "default_env": {
            "TZ": "UTC",
        },
    },
    {
        "id": "crafty",
        "name": "Crafty",
        "description": "Game server control panel for home labs.",
        "category": "Dev",
        "image": "registry.gitlab.com/crafty-controller/crafty-4:latest",
        "version": "latest",
        "homepage": "https://craftycontrol.com",
        "default_port": 8443,
        "container_port": 8443,
        "default_env": {
            "TZ": "UTC",
        },
    },
    {
        "id": "dozzle",
        "name": "Dozzle",
        "description": "Real-time Docker log viewer with a lightweight web UI.",
        "category": "Monitoring",
        "image": "amir20/dozzle:latest",
        "version": "latest",
        "homepage": "https://dozzle.dev",
        "default_port": 8082,
        "container_port": 8080,
        "default_env": {
            "DOZZLE_LEVEL": "info",
        },
        "default_binds": [
            "/var/run/docker.sock:/var/run/docker.sock:ro",
        ],
    },
    {
        "id": "filebrowser",
        "name": "Filebrowser",
        "description": "Web-based file management for local and mounted folders.",
        "category": "Productivity",
        "image": "filebrowser/filebrowser:latest",
        "version": "latest",
        "homepage": "https://filebrowser.org",
        "default_port": 8084,
        "container_port": 80,
        "default_env": {},
    },
    {
        "id": "nextcloud",
        "name": "Nextcloud",
        "description": "Private cloud with files, calendar, and collaboration.",
        "category": "Productivity",
        "image": "nextcloud:latest",
        "version": "latest",
        "homepage": "https://nextcloud.com",
        "default_port": 8080,
        "container_port": 80,
        "default_env": {},
    },
    {
        "id": "gitea",
        "name": "Gitea",
        "description": "Lightweight self-hosted Git service.",
        "category": "Dev",
        "image": "gitea/gitea:latest",
        "version": "latest",
        "homepage": "https://about.gitea.com",
        "default_port": 3003,
        "container_port": 3000,
        "default_env": {
            "USER_UID": "1000",
            "USER_GID": "1000",
        },
    },
    {
        "id": "home-assistant",
        "name": "Home Assistant",
        "description": "Open-source home automation platform and dashboard.",
        "category": "Productivity",
        "image": "ghcr.io/home-assistant/home-assistant:stable",
        "version": "stable",
        "homepage": "https://www.home-assistant.io",
        "default_port": 8123,
        "container_port": 8123,
        "default_env": {
            "TZ": "UTC",
        },
    },
    {
        "id": "immich",
        "name": "Immich",
        "description": (
            "Self-hosted photo platform. "
            "Production deployments should include external Redis/PostgreSQL."
        ),
        "category": "Media",
        "image": "ghcr.io/immich-app/immich-server:release",
        "version": "release",
        "homepage": "https://immich.app",
        "default_port": 2283,
        "container_port": 2283,
        "default_env": {
            "TZ": "UTC",
        },
    },
    {
        "id": "jenkins",
        "name": "Jenkins",
        "description": "Automation server for CI/CD pipelines and jobs.",
        "category": "Dev",
        "image": "jenkins/jenkins:lts",
        "version": "lts",
        "homepage": "https://www.jenkins.io",
        "default_port": 8085,
        "container_port": 8080,
        "default_env": {},
    },
    {
        "id": "vaultwarden",
        "name": "Vaultwarden",
        "description": "Bitwarden-compatible password manager server.",
        "category": "Security",
        "image": "vaultwarden/server:latest",
        "version": "latest",
        "homepage": "https://github.com/dani-garcia/vaultwarden",
        "default_port": 8081,
        "container_port": 80,
        "default_env": {
            "WEBSOCKET_ENABLED": "true",
            "SIGNUPS_ALLOWED": "false",
        },
    },
    {
        "id": "uptime-kuma",
        "name": "Uptime Kuma",
        "description": "Self-hosted monitoring and status page dashboard.",
        "category": "Monitoring",
        "image": "louislam/uptime-kuma:1",
        "version": "1",
        "homepage": "https://uptime.kuma.pet",
        "default_port": 3001,
        "container_port": 3001,
        "default_env": {},
    },
    {
        "id": "n8n",
        "name": "n8n",
        "description": "Workflow automation platform for integrations and jobs.",
        "category": "Productivity",
        "image": "n8nio/n8n:latest",
        "version": "latest",
        "homepage": "https://n8n.io",
        "default_port": 5678,
        "container_port": 5678,
        "default_env": {
            "TZ": "UTC",
        },
    },
    {
        "id": "openvpn",
        "name": "OpenVPN",
        "description": "OpenVPN Access Server web admin endpoint.",
        "category": "Security",
        "image": "lscr.io/linuxserver/openvpn-as:latest",
        "version": "latest",
        "homepage": "https://openvpn.net/access-server/",
        "default_port": 943,
        "container_port": 943,
        "default_env": {
            "PUID": "1000",
            "PGID": "1000",
            "TZ": "UTC",
        },
    },
    {
        "id": "pihole",
        "name": "Pi-hole",
        "description": "DNS sinkhole with a web admin interface.",
        "category": "Security",
        "image": "pihole/pihole:latest",
        "version": "latest",
        "homepage": "https://pi-hole.net",
        "default_port": 8086,
        "container_port": 80,
        "default_env": {
            "TZ": "UTC",
            "WEBPASSWORD": "change-me",
        },
    },
    {
        "id": "plex",
        "name": "Plex",
        "description": "Media server for streaming your personal content library.",
        "category": "Media",
        "image": "lscr.io/linuxserver/plex:latest",
        "version": "latest",
        "homepage": "https://www.plex.tv",
        "default_port": 32400,
        "container_port": 32400,
        "default_env": {
            "PUID": "1000",
            "PGID": "1000",
            "TZ": "UTC",
        },
    },
    {
        "id": "prowlarr",
        "name": "Prowlarr",
        "description": "Indexer manager for Sonarr/Radarr ecosystems.",
        "category": "Media",
        "image": "lscr.io/linuxserver/prowlarr:latest",
        "version": "latest",
        "homepage": "https://wiki.servarr.com/prowlarr",
        "default_port": 9696,
        "container_port": 9696,
        "default_env": {
            "PUID": "1000",
            "PGID": "1000",
            "TZ": "UTC",
        },
    },
    {
        "id": "qbittorrent",
        "name": "qBitTorrent",
        "description": "BitTorrent client with a web user interface.",
        "category": "Media",
        "image": "lscr.io/linuxserver/qbittorrent:latest",
        "version": "latest",
        "homepage": "https://www.qbittorrent.org",
        "default_port": 8090,
        "container_port": 8080,
        "default_env": {
            "PUID": "1000",
            "PGID": "1000",
            "TZ": "UTC",
            "WEBUI_PORT": "8080",
        },
    },
    {
        "id": "radarr",
        "name": "Radarr",
        "description": "Movie collection manager and downloader automation.",
        "category": "Media",
        "image": "lscr.io/linuxserver/radarr:latest",
        "version": "latest",
        "homepage": "https://radarr.video",
        "default_port": 7878,
        "container_port": 7878,
        "default_env": {
            "PUID": "1000",
            "PGID": "1000",
            "TZ": "UTC",
        },
    },
    {
        "id": "sonarr",
        "name": "Sonarr",
        "description": "TV show collection manager and downloader automation.",
        "category": "Media",
        "image": "lscr.io/linuxserver/sonarr:latest",
        "version": "latest",
        "homepage": "https://sonarr.tv",
        "default_port": 8989,
        "container_port": 8989,
        "default_env": {
            "PUID": "1000",
            "PGID": "1000",
            "TZ": "UTC",
        },
    },
    {
        "id": "stremio",
        "name": "Stremio",
        "description": "Streaming add-on server for Stremio clients.",
        "category": "Media",
        "image": "stremio/server:latest",
        "version": "latest",
        "homepage": "https://www.stremio.com",
        "default_port": 11470,
        "container_port": 11470,
        "default_env": {},
    },
    {
        "id": "jellyfin",
        "name": "Jellyfin",
        "description": "Media server for movies, shows, and music.",
        "category": "Media",
        "image": "jellyfin/jellyfin:latest",
        "version": "latest",
        "homepage": "https://jellyfin.org",
        "default_port": 8096,
        "container_port": 8096,
        "default_env": {},
    },
    {
        "id": "jellyseer",
        "name": "Jellyseerr",
        "description": "Request management UI for Jellyfin and Plex users.",
        "category": "Media",
        "image": "fallenbagel/jellyseerr:latest",
        "version": "latest",
        "homepage": "https://github.com/Fallenbagel/jellyseerr",
        "default_port": 5055,
        "container_port": 5055,
        "default_env": {
            "LOG_LEVEL": "info",
        },
    },
]


def list_templates(
    category: str | None = None,
    search: str | None = None,
) -> list[MarketplaceTemplate]:
    """List templates with optional category and text filtering."""
    result = _TEMPLATES

    if category:
        lowered_category = category.strip().lower()
        result = [
            template for template in result if template["category"].lower() == lowered_category
        ]

    if search:
        needle = search.strip().lower()
        if needle:
            result = [
                template
                for template in result
                if needle in template["name"].lower()
                or needle in template["description"].lower()
                or needle in template["id"].lower()
            ]

    return sorted(result, key=lambda template: template["name"].lower())


def get_template(template_id: str) -> MarketplaceTemplate:
    """Return one template by ID.

    Raises:
        ValueError: If template ID does not exist.
    """
    lowered_id = template_id.strip().lower()
    for template in _TEMPLATES:
        if template["id"].lower() == lowered_id:
            return template
    raise ValueError("Template not found")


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
    elif not retry and ((used_ports and host_port in used_ports) or not is_port_available(host_port)):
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


def sync_caddy_marketplace_routes(
    apps: list[tuple[str, int]],
    base_domain: str | None,
    *,
    https_enabled: bool = True,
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

    try:
        client = docker.from_env()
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


def _put_text_file_in_container(
    container: docker.models.containers.Container,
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


def _deploy_with_docker_sdk(
    template: MarketplaceTemplate,
    app_name: str,
    host_port: int,
    env: dict[str, str],
    volumes: list[MarketplaceVolumeSpec],
    installation: str | None = None,
) -> str:
    """Deploy container directly with Docker SDK when docker CLI is unavailable."""
    try:
        client = docker.from_env()
    except DockerException as exc:
        raise ValueError(f"Deploy failed: {exc}") from exc

    try:
        try:
            existing = client.containers.get(app_name)
            if installation and existing.labels.get("com.homelab.installation") == installation:
                if existing.status != "running":
                    existing.start()
                return f"Container started: {existing.short_id}"
            raise ValueError("Application with this name already exists")
        except NotFound:
            pass

        labels = {
            "com.homelab.managed": "true",
            "com.homelab.template": template["id"],
            "com.homelab.compose-project": app_name,
        }
        if installation:
            labels["com.homelab.installation"] = installation

        volume_mounts: dict[str, dict[str, str]] = {}
        for bind in template.get("default_binds") or []:
            parts = bind.split(":")
            if len(parts) >= 2:
                src = parts[0]
                dst = parts[1]
                mode = parts[2] if len(parts) >= 3 else "rw"
                volume_mounts[src] = {"bind": dst, "mode": mode}

        for item in volumes:
            volume_name = item["name"].strip()
            mount_path = item["mount_path"].strip()
            try:
                client.volumes.get(volume_name)
            except NotFound:
                client.volumes.create(name=volume_name, labels=labels)

            volume_mounts[volume_name] = {"bind": mount_path, "mode": "rw"}

        port_key = f"{template['container_port']}/tcp"
        container = client.containers.run(
            template["image"],
            name=app_name,
            detach=True,
            ports={port_key: host_port},
            environment=env,
            volumes=volume_mounts,
            restart_policy={"Name": "unless-stopped"},
            labels=labels,
        )
        return f"Container started: {container.short_id}"
    except APIError as exc:
        raise ValueError(f"Deploy failed: {exc.explanation}") from exc
    finally:
        client.close()


def get_all_container_statuses() -> dict[str, str]:
    """Fetch statuses for all Docker containers in one sparse listing call."""
    try:
        client = docker.from_env()
    except DockerException:
        return {}

    try:
        statuses: dict[str, str] = {}
        for container in client.containers.list(all=True, sparse=True):
            attrs = getattr(container, "attrs", None) or {}
            names = attrs.get("Names") or []
            state = attrs.get("State")
            if isinstance(state, dict):
                state = state.get("Status")
            status = str(state or getattr(container, "status", "unknown")).lower()
            for raw_name in names:
                cleaned = str(raw_name).lstrip("/")
                if cleaned:
                    statuses[cleaned] = status
        return statuses
    except Exception:
        return {}
    finally:
        client.close()


def get_container_status(container_name: str) -> str:
    """Return live container status by name, or 'not-found'/'unknown'."""
    try:
        client = docker.from_env()
    except DockerException:
        return "unknown"

    try:
        container = client.containers.get(container_name)
        return str(container.status)
    except NotFound:
        return "not-found"
    except APIError:
        return "unknown"
    except Exception:
        return "unknown"
    finally:
        client.close()


def _cleanup_compose_network(client: Any, compose_project: str | None) -> None:
    """Remove an orphaned Compose default bridge network when empty."""
    if not compose_project:
        return
    for candidate in (f"{compose_project}_default", compose_project):
        try:
            net = client.networks.get(candidate)
            net.reload()
            if not (net.attrs.get("Containers") or {}):
                net.remove()
        except (NotFound, APIError, DockerException):
            pass


def remove_deployed_app(container_name: str, app_dir: str, purge_files: bool = False) -> str:
    """Remove deployed marketplace container, its Compose network, and optionally app files."""
    app_path = Path(app_dir)
    compose_file = app_path / "docker-compose.yml"
    compose_project: str | None = None

    # Prefer `docker compose down` so the dedicated `homelab-<id>_default`
    # bridge network is cleaned up instead of leaking until Docker's subnet pool fills.
    if compose_file.is_file():
        try:
            proc = subprocess.run(
                ["docker", "compose", "-f", str(compose_file), "down", "--remove-orphans"],
                cwd=str(app_path),
                capture_output=True,
                text=True,
                timeout=60,
                check=False,
            )
            if proc.returncode != 0:
                pass  # Fall through to SDK cleanup below
        except (OSError, subprocess.TimeoutExpired):
            pass

    try:
        client = docker.from_env()
    except DockerException as exc:
        raise ValueError(f"Failed to connect to docker: {exc}") from exc

    try:
        try:
            container = client.containers.get(container_name)
        except NotFound:
            container = None

        if container is not None:
            labels = (container.attrs.get("Config") or {}).get("Labels") or {}
            compose_project = str(
                labels.get("com.docker.compose.project")
                or (
                    f"homelab-{labels['com.homelab.installation']}"
                    if labels.get("com.homelab.installation")
                    else ""
                )
            ) or None
            try:
                container.stop(timeout=10)
            except APIError:
                pass
            container.remove(v=False, force=True)

        if compose_project is None and compose_file.is_file():
            try:
                first_line = compose_file.read_text(encoding="utf-8").splitlines()[0].strip()
                if first_line.startswith("name: "):
                    compose_project = first_line.removeprefix("name: ").strip()
            except (OSError, IndexError):
                pass
        _cleanup_compose_network(client, compose_project)
    except APIError as exc:
        raise ValueError(f"Failed to remove app container: {exc.explanation}") from exc
    finally:
        client.close()

    if purge_files and app_path.exists() and app_path.is_dir():
        shutil.rmtree(app_path)

    return "Application removed"


def update_deployed_app(app_dir: str, compose_path: str) -> str:
    """Pull latest container images and recreate a deployed marketplace/custom Compose stack."""
    compose_file = Path(compose_path)
    app_path = Path(app_dir)
    if not compose_file.is_file():
        raise ValueError("Compose file not found for installed app")

    try:
        pull = subprocess.run(
            ["docker", "compose", "-f", str(compose_file), "pull"],
            cwd=str(app_path),
            capture_output=True,
            text=True,
            timeout=180,
            check=False,
        )
        if pull.returncode != 0:
            err = pull.stderr.strip() or pull.stdout.strip() or "docker compose pull failed"
            raise ValueError(f"Update pull failed: {err}")

        up = subprocess.run(
            ["docker", "compose", "-f", str(compose_file), "up", "-d"],
            cwd=str(app_path),
            capture_output=True,
            text=True,
            timeout=180,
            check=False,
        )
        if up.returncode != 0:
            err = up.stderr.strip() or up.stdout.strip() or "docker compose up failed"
            raise ValueError(f"Update apply failed: {err}")
    except OSError as exc:
        raise ValueError(f"Failed to run docker compose: {exc}") from exc
    except subprocess.TimeoutExpired as exc:
        raise ValueError("App update timed out") from exc

    return (up.stdout or pull.stdout or "Application updated successfully").strip()


def deploy_custom_compose(
    app_name: str,
    compose_yaml: str,
    env: dict[str, str],
    host_port: int | None = None,
) -> MarketplaceDeployResult:
    """Validate and deploy a user-supplied Docker Compose stack."""
    import yaml

    cleaned_name = app_name.strip()
    if not APP_NAME_PATTERN.fullmatch(cleaned_name):
        raise ValueError(
            "App name must be 3-41 lowercase letters, numbers, or hyphens (DNS-safe)"
        )
    if not compose_yaml or not compose_yaml.strip():
        raise ValueError("Compose YAML content is required")
    try:
        parsed = yaml.safe_load(compose_yaml)
    except yaml.YAMLError as exc:
        raise ValueError(f"Invalid Compose YAML: {exc}") from exc
    if not isinstance(parsed, dict) or not isinstance(parsed.get("services"), dict) or not parsed["services"]:
        raise ValueError("Compose YAML must define a non-empty 'services' mapping")

    if host_port is not None:
        if host_port < 1 or host_port > 65535:
            raise ValueError("Host port must be between 1 and 65535")
        if not is_port_available(host_port):
            raise ValueError(f"Host port {host_port} is already in use")

    root = Path(settings.MARKETPLACE_APPS_DIR).expanduser().resolve()
    root.mkdir(parents=True, exist_ok=True)
    app_dir = root / cleaned_name
    if app_dir.exists():
        raise ValueError("App directory already exists on disk")
    app_dir.mkdir(parents=True, exist_ok=False)

    compose_path = app_dir / "docker-compose.yml"
    env_path = app_dir / ".env"

    try:
        compose_path.write_text(compose_yaml, encoding="utf-8")
        env_lines = []
        for k, v in env.items():
            key = k.strip()
            if not key or "\n" in key or "\r" in key or "\n" in v or "\r" in v:
                raise ValueError(f"Invalid environment variable: {key!r}")
            env_lines.append(f"{key}={v}")
        env_path.write_text("\n".join(env_lines) + ("\n" if env_lines else ""), encoding="utf-8")

        proc = subprocess.run(
            ["docker", "compose", "-p", f"homelab-custom-{cleaned_name}", "-f", str(compose_path), "up", "-d"],
            cwd=str(app_dir),
            capture_output=True,
            text=True,
            timeout=180,
            check=False,
        )
        if proc.returncode != 0:
            err = proc.stderr.strip() or proc.stdout.strip() or "docker compose up failed"
            shutil.rmtree(app_dir, ignore_errors=True)
            raise ValueError(f"Custom stack deploy failed: {err}")
    except ValueError:
        shutil.rmtree(app_dir, ignore_errors=True)
        raise
    except (OSError, subprocess.TimeoutExpired) as exc:
        shutil.rmtree(app_dir, ignore_errors=True)
        raise ValueError(f"Failed to deploy custom stack: {exc}") from exc

    return {
        "status": "ok",
        "template_id": "custom",
        "app_name": cleaned_name,
        "host_port": host_port or 0,
        "app_dir": str(app_dir),
        "compose_path": str(compose_path),
        "app_url": f"http://127.0.0.1:{host_port}" if host_port else "",
        "output": proc.stdout.strip() or "Custom stack deployed successfully",
    }

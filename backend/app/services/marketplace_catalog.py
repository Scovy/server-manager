"""Static marketplace application catalog and template types."""

from __future__ import annotations

import re
from typing import NotRequired, TypedDict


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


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
    {
        "id": "glances",
        "name": "Glances",
        "description": "Cross-platform system and container monitoring tool with web interface.",
        "category": "Monitoring",
        "image": "nicolargo/glances:latest-full",
        "version": "latest-full",
        "homepage": "https://nicolargo.github.io/glances/",
        "default_port": 61208,
        "container_port": 61208,
        "default_env": {
            "TZ": "UTC",
            "GLANCES_OPT": "-w",
        },
        "default_binds": [
            "/var/run/docker.sock:/var/run/docker.sock:ro",
        ],
    },
    {
        "id": "grafana",
        "name": "Grafana",
        "description": "Open-source analytics and interactive visualization web application.",
        "category": "Monitoring",
        "image": "grafana/grafana-oss:latest",
        "version": "latest",
        "homepage": "https://grafana.com",
        "default_port": 3004,
        "container_port": 3000,
        "default_env": {
            "TZ": "UTC",
        },
    },
    {
        "id": "speedtest-tracker",
        "name": "Speedtest Tracker",
        "description": "Self-hosted internet performance tracker that runs regular speedtests.",
        "category": "Monitoring",
        "image": "lscr.io/linuxserver/speedtest-tracker:latest",
        "version": "latest",
        "homepage": "https://docs.speedtest-tracker.dev",
        "default_port": 8091,
        "container_port": 80,
        "default_env": {
            "PUID": "1000",
            "PGID": "1000",
            "TZ": "UTC",
            "DB_CONNECTION": "sqlite",
        },
    },
    {
        "id": "beszel",
        "name": "Beszel",
        "description": (
            "Lightweight server resource monitoring hub with historical data and alerts."
        ),
        "category": "Monitoring",
        "image": "henrygd/beszel:latest",
        "version": "latest",
        "homepage": "https://beszel.dev",
        "default_port": 8092,
        "container_port": 8090,
        "default_env": {
            "TZ": "UTC",
        },
    },
    {
        "id": "prometheus",
        "name": "Prometheus",
        "description": "Systems and service monitoring system with a time-series database.",
        "category": "Monitoring",
        "image": "prom/prometheus:latest",
        "version": "latest",
        "homepage": "https://prometheus.io",
        "default_port": 9090,
        "container_port": 9090,
        "default_env": {
            "TZ": "UTC",
        },
    },
    {
        "id": "bazarr",
        "name": "Bazarr",
        "description": (
            "Companion application to Sonarr and Radarr that manages and downloads subtitles."
        ),
        "category": "Media",
        "image": "lscr.io/linuxserver/bazarr:latest",
        "version": "latest",
        "homepage": "https://www.bazarr.media",
        "default_port": 6767,
        "container_port": 6767,
        "default_env": {
            "PUID": "1000",
            "PGID": "1000",
            "TZ": "UTC",
        },
    },
    {
        "id": "audiobookshelf",
        "name": "Audiobookshelf",
        "description": "Self-hosted audiobook and podcast server with progress sync.",
        "category": "Media",
        "image": "ghcr.io/advplyr/audiobookshelf:latest",
        "version": "latest",
        "homepage": "https://www.audiobookshelf.org",
        "default_port": 13378,
        "container_port": 80,
        "default_env": {
            "TZ": "UTC",
        },
    },
    {
        "id": "navidrome",
        "name": "Navidrome",
        "description": (
            "Modern music server and streamer compatible with Subsonic/Airsonic clients."
        ),
        "category": "Media",
        "image": "deluan/navidrome:latest",
        "version": "latest",
        "homepage": "https://www.navidrome.org",
        "default_port": 4533,
        "container_port": 4533,
        "default_env": {
            "TZ": "UTC",
        },
    },
    {
        "id": "kavita",
        "name": "Kavita",
        "description": (
            "Fast, feature-rich, cross-platform reading server for comics, manga, and ebooks."
        ),
        "category": "Media",
        "image": "jvmilazz0/kavita:latest",
        "version": "latest",
        "homepage": "https://www.kavitareader.com",
        "default_port": 5000,
        "container_port": 5000,
        "default_env": {
            "TZ": "UTC",
        },
    },
    {
        "id": "tautulli",
        "name": "Tautulli",
        "description": "Monitoring, analytics, and notifications tool for Plex Media Server.",
        "category": "Media",
        "image": "lscr.io/linuxserver/tautulli:latest",
        "version": "latest",
        "homepage": "https://tautulli.com",
        "default_port": 8181,
        "container_port": 8181,
        "default_env": {
            "PUID": "1000",
            "PGID": "1000",
            "TZ": "UTC",
        },
    },
    {
        "id": "lidarr",
        "name": "Lidarr",
        "description": "Music collection manager for Usenet and BitTorrent users.",
        "category": "Media",
        "image": "lscr.io/linuxserver/lidarr:latest",
        "version": "latest",
        "homepage": "https://lidarr.audio",
        "default_port": 8686,
        "container_port": 8686,
        "default_env": {
            "PUID": "1000",
            "PGID": "1000",
            "TZ": "UTC",
        },
    },
    {
        "id": "sabnzbd",
        "name": "SABnzbd",
        "description": "Free and easy binary newsreader for automated Usenet downloads.",
        "category": "Media",
        "image": "lscr.io/linuxserver/sabnzbd:latest",
        "version": "latest",
        "homepage": "https://sabnzbd.org",
        "default_port": 8093,
        "container_port": 8080,
        "default_env": {
            "PUID": "1000",
            "PGID": "1000",
            "TZ": "UTC",
        },
    },
    {
        "id": "stirling-pdf",
        "name": "Stirling-PDF",
        "description": (
            "Locally hosted web application that performs various operations on PDF files."
        ),
        "category": "Productivity",
        "image": "frooodle/s-pdf:latest",
        "version": "latest",
        "homepage": "https://www.stirlingpdf.com",
        "default_port": 8094,
        "container_port": 8080,
        "default_env": {
            "TZ": "UTC",
        },
    },
    {
        "id": "mealie",
        "name": "Mealie",
        "description": "Self-hosted recipe manager, meal planner, and shopping list app.",
        "category": "Productivity",
        "image": "ghcr.io/mealie-recipes/mealie:latest",
        "version": "latest",
        "homepage": "https://mealie.io",
        "default_port": 9000,
        "container_port": 9000,
        "default_env": {
            "TZ": "UTC",
            "ALLOW_SIGNUP": "false",
        },
    },
    {
        "id": "homarr",
        "name": "Homarr",
        "description": (
            "Sleek and modern dashboard that puts all of your apps and services at your fingertips."
        ),
        "category": "Productivity",
        "image": "ghcr.io/homarr-labs/homarr:latest",
        "version": "latest",
        "homepage": "https://homarr.dev",
        "default_port": 7575,
        "container_port": 7575,
        "default_env": {
            "TZ": "UTC",
        },
    },
    {
        "id": "homepage",
        "name": "Homepage",
        "description": (
            "Highly customizable application dashboard with service and Docker integrations."
        ),
        "category": "Productivity",
        "image": "ghcr.io/gethomepage/homepage:latest",
        "version": "latest",
        "homepage": "https://gethomepage.dev",
        "default_port": 3005,
        "container_port": 3000,
        "default_env": {
            "PUID": "1000",
            "PGID": "1000",
            "TZ": "UTC",
        },
    },
    {
        "id": "memos",
        "name": "Memos",
        "description": "Privacy-first, lightweight note-taking service with Markdown support.",
        "category": "Productivity",
        "image": "neosmemo/memos:stable",
        "version": "stable",
        "homepage": "https://www.usememos.com",
        "default_port": 5230,
        "container_port": 5230,
        "default_env": {
            "TZ": "UTC",
        },
    },
    {
        "id": "pairdrop",
        "name": "PairDrop",
        "description": "Local file sharing in your browser inspired by Apple AirDrop.",
        "category": "Productivity",
        "image": "lscr.io/linuxserver/pairdrop:latest",
        "version": "latest",
        "homepage": "https://pairdrop.net",
        "default_port": 3006,
        "container_port": 3000,
        "default_env": {
            "PUID": "1000",
            "PGID": "1000",
            "TZ": "UTC",
        },
    },
    {
        "id": "freshrss",
        "name": "FreshRSS",
        "description": "Free, self-hostable RSS and Atom feed aggregator.",
        "category": "Productivity",
        "image": "lscr.io/linuxserver/freshrss:latest",
        "version": "latest",
        "homepage": "https://freshrss.org",
        "default_port": 8095,
        "container_port": 80,
        "default_env": {
            "PUID": "1000",
            "PGID": "1000",
            "TZ": "UTC",
        },
    },
    {
        "id": "code-server",
        "name": "code-server",
        "description": "Run VS Code on any machine anywhere and access it in the browser.",
        "category": "Dev",
        "image": "lscr.io/linuxserver/code-server:latest",
        "version": "latest",
        "homepage": "https://coder.com",
        "default_port": 8444,
        "container_port": 8443,
        "default_env": {
            "PUID": "1000",
            "PGID": "1000",
            "TZ": "UTC",
        },
    },
    {
        "id": "it-tools",
        "name": "IT-Tools",
        "description": "Collection of handy online tools for developers and system administrators.",
        "category": "Dev",
        "image": "corentinth/it-tools:latest",
        "version": "latest",
        "homepage": "https://it-tools.tech",
        "default_port": 8097,
        "container_port": 80,
        "default_env": {
            "TZ": "UTC",
        },
    },
    {
        "id": "cloudbeaver",
        "name": "CloudBeaver",
        "description": "Web-based database management tool supporting SQL and NoSQL databases.",
        "category": "Dev",
        "image": "dbeaver/cloudbeaver:latest",
        "version": "latest",
        "homepage": "https://dbeaver.io",
        "default_port": 8978,
        "container_port": 8978,
        "default_env": {
            "TZ": "UTC",
        },
    },
    {
        "id": "adminer",
        "name": "Adminer",
        "description": "Compact database management tool in a single PHP interface.",
        "category": "Dev",
        "image": "adminer:latest",
        "version": "latest",
        "homepage": "https://www.adminer.org",
        "default_port": 8098,
        "container_port": 8080,
        "default_env": {
            "TZ": "UTC",
        },
    },
    {
        "id": "pocketbase",
        "name": "PocketBase",
        "description": (
            "Open-source backend in one file with embedded SQLite database, auth, "
            "and admin dashboard."
        ),
        "category": "Dev",
        "image": "ghcr.io/muchobien/pocketbase:latest",
        "version": "latest",
        "homepage": "https://pocketbase.io",
        "default_port": 8099,
        "container_port": 8090,
        "default_env": {
            "TZ": "UTC",
        },
    },
    {
        "id": "cyberchef",
        "name": "CyberChef",
        "description": "Web app for encryption, encoding, compression, and data analysis.",
        "category": "Security",
        "image": "ghcr.io/gchq/cyberchef:latest",
        "version": "latest",
        "homepage": "https://gchq.github.io/CyberChef/",
        "default_port": 8100,
        "container_port": 80,
        "default_env": {
            "TZ": "UTC",
        },
    },
    {
        "id": "nginx-proxy-manager",
        "name": "Nginx Proxy Manager",
        "description": (
            "Reverse proxy management interface with free TLS certificates via Let's Encrypt."
        ),
        "category": "Security",
        "image": "jc21/nginx-proxy-manager:latest",
        "version": "latest",
        "homepage": "https://nginxproxymanager.com",
        "default_port": 8087,
        "container_port": 81,
        "default_env": {
            "TZ": "UTC",
        },
    },
    {
        "id": "whoogle-search",
        "name": "Whoogle Search",
        "description": (
            "Self-hosted, ad-free, privacy-respecting metasearch engine for Google results."
        ),
        "category": "Security",
        "image": "benbusby/whoogle-search:latest",
        "version": "latest",
        "homepage": "https://github.com/benbusby/whoogle-search",
        "default_port": 5001,
        "container_port": 5000,
        "default_env": {
            "TZ": "UTC",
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

"""Docker runtime lifecycle helpers for Marketplace apps."""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path
from typing import Any

from docker.errors import APIError, DockerException, NotFound

from app.config import settings
from app.services.marketplace_catalog import (
    APP_NAME_PATTERN,
    MarketplaceDeployResult,
    MarketplaceTemplate,
    MarketplaceVolumeSpec,
)


def _ms() -> Any:
    from app.services import marketplace_service

    return marketplace_service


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
        client = _ms().docker.from_env()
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
        client = _ms().docker.from_env()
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
        client = _ms().docker.from_env()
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
            _ms().subprocess.run(
                ["docker", "compose", "-f", str(compose_file), "down", "--remove-orphans"],
                cwd=str(app_path),
                capture_output=True,
                text=True,
                timeout=60,
                check=False,
            )
        except (OSError, subprocess.TimeoutExpired):
            pass

    try:
        client = _ms().docker.from_env()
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
        pull = _ms().subprocess.run(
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

        up = _ms().subprocess.run(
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
    import yaml  # type: ignore[import-untyped]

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
    if (
        not isinstance(parsed, dict)
        or not isinstance(parsed.get("services"), dict)
        or not parsed["services"]
    ):
        raise ValueError("Compose YAML must define a non-empty 'services' mapping")

    if host_port is not None:
        if host_port < 1 or host_port > 65535:
            raise ValueError("Host port must be between 1 and 65535")
        if not _ms().is_port_available(host_port):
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

        proc = _ms().subprocess.run(
            [
                "docker",
                "compose",
                "-p",
                f"homelab-custom-{cleaned_name}",
                "-f",
                str(compose_path),
                "up",
                "-d",
            ],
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

"""Compose file, .env management, and stack apply/update mixin."""

from __future__ import annotations

import json
import os
import re
import subprocess
import tempfile
from functools import cached_property
from pathlib import Path, PurePosixPath
from typing import Any

from docker.errors import APIError, NotFound

from app.services.docker_mounts import backend_container
from app.services.marketplace_service import ENV_FILE_REFERENCE


def _ds() -> Any:
    from app.services import docker_service

    return docker_service


class ComposeMixin:
    client: Any
    _get_container_or_raise: Any

    _COMPOSE_FILENAMES = (
        "docker-compose.yml",
        "docker-compose.yaml",
        "docker-compose.prod.yml",
        "compose.yml",
        "compose.yaml",
    )
    # Byte-exact grammar of Compose files the marketplace renderers generate,
    # current (name + labels) and legacy (bare services block) shape alike.
    _GENERATED_COMPOSE_PATTERN = re.compile(
        r"(?:name: homelab-[0-9a-f]{32}\n)?"
        r"services:\n"
        r"  (?P<service>[a-zA-Z0-9][a-zA-Z0-9_-]{2,40}):\n"
        r"    image: \S+\n"
        r"    container_name: (?P=service)\n"
        r"    restart: unless-stopped\n"
        r"(?:    labels:\n"
        r'      com.homelab.managed: "true"\n'
        r'      com.homelab.compose-project: "(?P=service)"\n'
        r'      com.homelab.template: "[^"\n]+"\n'
        r'      com.homelab.installation: "[0-9a-f]{32}"\n)?'
        r"    ports:\n"
        r'      - "[0-9]{1,5}:[0-9]{1,5}"\n'
        r'(?P<env_block>    environment:\n(?:      [^\s:]+: "[^"\n]*"\n)*)?'
        r'(?:    volumes:\n(?:      - "[^"\n]+:[^"\n]+"\n)+\n'
        r"volumes:\n(?:  [^\n]+\n    name: [^\n]+\n)+)?"
    )

    def get_compose(self, container_id: str) -> tuple[str, str]:
        """Read docker-compose file for a compose-managed container.

        Returns:
            Tuple[path, content]

        Raises:
            ValueError: if compose file cannot be resolved or read.
        """
        container = self._get_container_or_raise(container_id)
        path = self._resolve_compose_file(container)
        try:
            return str(path), path.read_text(encoding="utf-8")
        except OSError as exc:
            raise ValueError(f"Failed to read compose file: {exc}") from exc

    def update_compose(self, container_id: str, content: str) -> str:
        """Write docker-compose file for a compose-managed container.

        Returns:
            Updated file path.
        """
        if not content or not content.strip():
            raise ValueError("Compose content cannot be empty")
        try:
            import yaml  # type: ignore[import-untyped]

            parsed = yaml.safe_load(content)
            if not isinstance(parsed, dict):
                raise ValueError("Compose file must be a valid YAML mapping")
        except ImportError:
            pass
        except ValueError:
            raise
        except Exception as exc:
            raise ValueError(f"Invalid Compose YAML: {exc}") from exc

        container = self._get_container_or_raise(container_id)
        path = self._resolve_compose_file(container)
        try:
            path.write_text(content, encoding="utf-8")
            return str(path)
        except OSError as exc:
            raise ValueError(f"Failed to write compose file: {exc}") from exc

    def get_env(self, container_id: str) -> dict[str, str]:
        """Return env vars inferred from running container configuration."""
        container = self._get_container_or_raise(container_id)
        raw_env = container.attrs.get("Config", {}).get("Env", []) or []
        env: dict[str, str] = {}
        for item in raw_env:
            if "=" in item:
                key, value = item.split("=", 1)
                env[key] = value
        return env

    def update_env(self, container_id: str, env: dict[str, str]) -> dict[str, str]:
        """Persist env vars into Compose .env file if resolvable.

        If no compose env file label is available, raises ValueError.
        """
        for key, value in env.items():
            if not key.strip() or any(ch in key for ch in ("\r", "\n", "=")):
                raise ValueError(f"Invalid environment variable key: {key!r}")
            if "\r" in value or "\n" in value:
                raise ValueError(
                    f"Environment value for '{key}' cannot contain newline characters"
                )

        container = self._get_container_or_raise(container_id)
        path = self._resolve_env_file(container)
        # Before the new values land, turn an untouched generated app into an
        # env_file consumer so this save (and later Apply) actually takes effect.
        self._migrate_generated_compose_env(container, path)
        lines = [f"{key}={value}" for key, value in sorted(env.items())]
        text = "\n".join(lines) + "\n"
        try:
            path.write_text(text, encoding="utf-8")
            return env
        except OSError as exc:
            raise ValueError(f"Failed to write env file: {exc}") from exc

    def _build_compose_command(
        self, container: Any
    ) -> tuple[list[str], dict[str, Any]]:
        directory = self._project_directory(container)
        files = self._compose_files(container)
        labels = container.attrs.get("Config", {}).get("Labels") or {}
        command = ["docker", "compose"]
        if os.getenv("HOMELAB_DATA_MOUNT"):
            # Compose resolves relative bind paths on its client, while Docker
            # creates those mounts on the daemon host. Use the host's path names.
            runner, paths = self._compose_runner([directory, *files])
            command = [*runner, "docker", "compose"]
            directory, *files = paths

        project = labels.get("com.docker.compose.project")
        if project:
            command.extend(["--project-name", str(project)])
        for path in files:
            command.extend(["-f", str(path)])
        command.extend(["--project-directory", str(directory)])
        return command, labels

    def apply_compose(self, container_id: str) -> dict[str, str]:
        """Apply compose/env changes by recreating the compose project."""
        container = self._get_container_or_raise(container_id)
        command, labels = self._build_compose_command(container)
        project = labels.get("com.docker.compose.project")
        legacy = labels.get("com.homelab.managed") == "true" and not project
        if legacy:
            # The container predates Compose; _apply_legacy_compose resolves and
            # pins the project identity `docker compose config` reports.
            return self._apply_legacy_compose(container, command)
        return self._run_compose([*command, "up", "-d", "--force-recreate"])

    def update_compose_stack(self, container_id: str) -> dict[str, str]:
        """Pull latest images and recreate the container's Compose project."""
        container = self._get_container_or_raise(container_id)
        command, _ = self._build_compose_command(container)
        pull_res = self._run_compose([*command, "pull"])
        up_res = self._run_compose([*command, "up", "-d"])
        combined = "\n".join(
            part for part in (pull_res.get("output"), up_res.get("output")) if part
        )
        return {"status": "ok", "output": combined or "Stack updated successfully"}

    def _compose_runner(self, paths: list[Path]) -> tuple[list[str], list[Path]]:
        mounts = sorted(
            self._backend.attrs["Mounts"], key=lambda item: len(item["Destination"]), reverse=True
        )
        bindings = {}
        host_paths = []
        for local in paths:
            for mount in mounts:
                destination = Path(mount["Destination"]).resolve()
                if not local.resolve().is_relative_to(destination):
                    continue
                source = mount["Source"]
                host_paths.append(Path(source) / local.resolve().relative_to(destination))
                kind = mount["Type"]
                if kind not in {"bind", "volume"}:
                    raise ValueError("Unsupported mount type for the Compose project")
                resource = mount["Name"] if kind == "volume" else source
                bindings[source] = f"type={kind},src={resource},dst={source},readonly"
                break
            else:
                raise ValueError("Compose project has no verified host mount")
        sock = next((m for m in mounts if m["Destination"] == "/var/run/docker.sock"), None)
        if not sock:
            raise ValueError("The backend Docker socket mount is unavailable")
        runner = [
            "docker",
            "run",
            "--rm",
            "--network",
            "none",
            "--workdir",
            str(host_paths[0]),
            "--mount",
            f"type=bind,src={sock['Source']},dst=/var/run/docker.sock",
        ]
        for binding in bindings.values():
            runner.extend(["--mount", binding])
        # Override the HTTP server entrypoint. The selected image already has the CLI.
        runner.extend(["--entrypoint", "/usr/bin/env", self._backend.image.id])
        return runner, host_paths

    def _apply_legacy_compose(self, container: Any, command: list[str]) -> dict[str, str]:
        """Adopt an existing SDK-installed app while keeping a recoverable old container."""
        # Actual project identity as Compose itself resolves it (handles quoted
        # names, trailing comments and env overrides); pinned so `up` cannot drift.
        project, services = self._compose_identity(command)
        command.extend(["--project-name", project])
        name = str(container.name)
        running = container.status == "running"
        previous = f"{name}-before-compose-{container.short_id}"
        container.rename(previous)
        try:
            if running:
                container.stop()
            result = self._run_compose([*command, "up", "-d"])
        except Exception as exc:
            # Remove only a replacement demonstrably created by this Compose run:
            # both the project and the service identity have to match.
            try:
                replacement = self.client.containers.get(name)
            except NotFound:
                replacement = None
            if replacement is not None:
                labels = replacement.attrs["Config"].get("Labels") or {}
                if (
                    labels.get("com.docker.compose.project") == project
                    and labels.get("com.docker.compose.service") in services
                ):
                    replacement.remove(force=True)
            recovered = name
            try:
                container.rename(name)
            except APIError:
                # A foreign container keeps the name; never remove it. Keep the
                # old container available under its backup name instead.
                recovered = previous
            if running:
                container.start()
            raise ValueError(
                f"{exc} The original container is available as '{recovered}'."
            ) from exc
        container.remove()
        return result

    def _compose_identity(self, command: list[str]) -> tuple[str, set[str]]:
        """Validate the project and return the identity this Compose run will use."""
        rendered = self._run_compose([*command, "config", "--format", "json"])
        try:
            config = json.loads(rendered["output"])
            project = str(config["name"])
            services = {str(name) for name in config["services"]}
        except (KeyError, TypeError, ValueError) as exc:
            raise ValueError("docker compose returned an unreadable project identity") from exc
        if not project or not services:
            raise ValueError("docker compose returned an empty project identity")
        return project, services

    def _migrate_generated_compose_env(self, container: Any, env_path: Path) -> None:
        """At env-save time, switch an untouched generated Compose file to .env.

        Compose lets `environment` win over `env_file`, so the inline block must
        go before saved values can take effect. Origin can only be proven for a
        pristine pair: the file byte-matches the generated grammar and its inline
        keys AND values equal the current .env, exactly as deployment wrote
        them. Anything else may carry hand edits that cannot be told apart from
        .env edits, so such files are never rewritten here: a diverging
        generated pair is refused with the manual merge recipe, and custom or
        already-switched layouts are left alone silently. Apply never touches
        the compose file.
        """
        try:
            compose_path = self._resolve_compose_file(container)
            text = compose_path.read_text(encoding="utf-8")
        except (OSError, ValueError):
            return  # No usable compose file; a plain .env write stays valid.
        match = self._GENERATED_COMPOSE_PATTERN.fullmatch(text)
        env_block = match.group("env_block") if match else None
        if not env_block:
            return
        try:
            existing = _ds().parse_env_payload(env_path.read_text(encoding="utf-8"))
        except OSError as exc:
            raise ValueError(f"Failed to read {env_path}: {exc}") from exc
        inline = dict(re.findall(r'(?m)^      ([^:\s]+): "(.*)"$', env_block))
        if inline != existing:
            diffs = sorted(
                key for key in set(inline) | set(existing) if inline.get(key) != existing.get(key)
            )
            raise ValueError(
                f"The compose file and .env of this app disagree for {diffs}, so this "
                "editor cannot switch the app to .env without possibly dropping your "
                "manual edits. Finish by hand: replace the `environment:` block in "
                f"{compose_path} with 'env_file: [{{path: .env, format: raw}}]' "
                "(or align the file with .env), then save again."
            )
        # Unique temp file in the same directory: never clobbers an existing
        # name or symlink, safe under parallel operations; os.replace is atomic.
        handle, tmp_name = tempfile.mkstemp(
            prefix=compose_path.name + ".", suffix=".tmp", dir=compose_path.parent
        )
        tmp = Path(tmp_name)
        try:
            with os.fdopen(handle, "w", encoding="utf-8") as stream:
                stream.write(text.replace(env_block, ENV_FILE_REFERENCE + "\n"))
            if os.name == "posix":
                os.chmod(tmp, os.stat(compose_path).st_mode & 0o777)
            _ds().os.replace(tmp, compose_path)
        except OSError as exc:
            tmp.unlink(missing_ok=True)
            raise ValueError(f"Failed to write compose file: {exc}") from exc

    @staticmethod
    def _run_compose(command: list[str]) -> dict[str, str]:
        try:
            proc = _ds().subprocess.run(
                command,
                capture_output=True,
                text=True,
                timeout=180,
                check=False,
            )
        except OSError as exc:
            raise ValueError(f"Failed to run docker compose: {exc}") from exc
        except subprocess.TimeoutExpired as exc:
            raise ValueError("docker compose apply timed out") from exc

        if proc.returncode != 0:
            stderr = proc.stderr.strip() or proc.stdout.strip() or "Unknown docker compose error"
            raise ValueError(f"Apply failed: {stderr}")

        return {
            "status": "ok",
            "output": proc.stdout.strip() or "Compose project recreated successfully",
        }


    def _map_host_path(self, raw: str) -> Path:
        if not os.getenv("HOMELAB_DATA_MOUNT"):
            native = Path(raw)
            if native.is_absolute():
                return native
            raise ValueError("Expected an absolute Compose project path")

        host = PurePosixPath(raw)
        if not host.is_absolute() or ".." in host.parts:
            raise ValueError("Invalid host project path")
        mounts = self._backend.attrs["Mounts"]
        # Match the most specific host directory. Never guess from a filename.
        for mount in sorted(mounts, key=lambda item: len(item["Source"]), reverse=True):
            source = PurePosixPath(mount["Source"])
            destination = Path(mount["Destination"])
            if host.is_relative_to(source) and destination.is_dir():
                mapped = (destination / host.relative_to(source)).resolve()
                if mapped.is_relative_to(destination.resolve()):
                    return mapped
        raise ValueError("The selected Compose project is not mounted in the backend")

    @cached_property
    def _backend(self) -> Any:
        return backend_container(self.client)

    def _project_directory(self, container: Any) -> Path:
        labels = container.attrs.get("Config", {}).get("Labels") or {}
        if labels.get("com.homelab.managed") == "true":
            name = str(labels.get("com.homelab.compose-project") or container.name)
            root = Path(_ds().settings.MARKETPLACE_APPS_DIR).resolve()
            candidate = (root / name).resolve()
            if candidate.parent == root and candidate.name == name and candidate.is_dir():
                return candidate
            raise ValueError("Marketplace project directory not found")

        working_dir = str(labels.get("com.docker.compose.project.working_dir") or "")
        if working_dir:
            directory = self._map_host_path(working_dir)
            if directory.is_dir():
                return directory
        raise ValueError("Compose project directory not found")

    def _compose_files(self, container: Any) -> list[Path]:
        directory = self._project_directory(container)
        labels = (container.attrs.get("Config") or {}).get("Labels") or {}
        configured = str(labels.get("com.docker.compose.project.config_files") or "")
        if configured and labels.get("com.homelab.managed") != "true":
            files = []
            for raw in configured.split(","):
                name = raw.strip()
                if PurePosixPath(name).is_absolute() or Path(name).is_absolute():
                    path = self._map_host_path(name)
                else:
                    path = (directory / name).resolve()
                    if not path.is_relative_to(directory.resolve()):
                        raise ValueError("Compose path is outside the project")
                if not path.is_file():
                    raise ValueError("Configured Compose file not found")
                files.append(path)
            return files

        candidates = [directory / name for name in self._COMPOSE_FILENAMES]
        matches = [path for path in candidates if path.is_file()]
        if len(matches) != 1:
            raise ValueError("Cannot uniquely identify the Compose file for this project")
        return matches

    def _resolve_compose_file(self, container: Any) -> Path:
        return self._compose_files(container)[0]

    def _resolve_env_file(self, container: Any) -> Path:
        path = self._project_directory(container) / ".env"
        if not path.is_file():
            raise ValueError(".env file not found for compose project")
        return path

    def get_env_file(self, container_id: str) -> str:
        path = self._resolve_env_file(self._get_container_or_raise(container_id))
        return path.read_text(encoding="utf-8")


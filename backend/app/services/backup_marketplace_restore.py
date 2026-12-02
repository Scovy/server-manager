"""Marketplace application restoration helpers for BackupService."""

from __future__ import annotations

import sqlite3
import subprocess
from pathlib import Path
from typing import Any

from app.services.marketplace_service import MarketplaceVolumeSpec, get_template


def _bs() -> Any:
    from app.services import backup_service

    return backup_service


class BackupMarketplaceRestoreMixin:
    _apps_dir: Any

    def _restore_marketplace_apps_from_backup_database(
        self, database_path: Path
    ) -> dict[str, list[str]]:
        if not database_path.exists() or not database_path.is_file():
            return {"restored": [], "errors": ["Marketplace restore skipped: database not found"]}

        app_rows = self._read_marketplace_app_rows(database_path)
        if not app_rows:
            return {"restored": [], "errors": []}

        restored: list[str] = []
        errors: list[str] = []
        for row in app_rows:
            app_name = row["app_name"]
            template_id = row["template_id"]
            host_port = row["host_port"]
            compose_path = self._resolve_marketplace_compose_path(row)
            if compose_path is None:
                errors.append(f"Skipped {app_name}: compose file not found")
                continue
            app_dir = compose_path.parent

            try:
                proc = _bs().subprocess.run(
                    ["docker", "compose", "-f", str(compose_path), "up", "-d"],
                    cwd=str(app_dir),
                    capture_output=True,
                    text=True,
                    timeout=180,
                    check=False,
                )
                if proc.returncode != 0:
                    stderr = (
                        proc.stderr.strip()
                        or proc.stdout.strip()
                        or "Unknown docker compose error"
                    )
                    errors.append(f"Failed to restore app {app_name}: {stderr}")
                    continue
                restored.append(app_name)
                continue
            except OSError as exc:
                if exc.errno != 2:
                    errors.append(f"Failed to restore app {app_name}: {exc}")
                    continue
            except subprocess.TimeoutExpired:
                errors.append(f"Failed to restore app {app_name}: docker compose restore timed out")
                continue

            try:
                template = get_template(template_id)
            except ValueError as exc:
                errors.append(f"Failed to restore app {app_name}: {exc}")
                continue

            env = self._read_env_file(app_dir / ".env")
            volumes = self._parse_named_volume_specs(compose_path)
            try:
                _bs()._deploy_with_docker_sdk(
                    template=template,
                    app_name=app_name,
                    host_port=host_port,
                    env=env,
                    volumes=volumes,
                )
                restored.append(app_name)
            except ValueError as exc:
                errors.append(f"Failed to restore app {app_name}: {exc}")

        return {"restored": restored, "errors": errors}

    @staticmethod
    def _read_marketplace_app_rows(database_path: Path) -> list[dict[str, Any]]:
        try:
            with sqlite3.connect(str(database_path)) as conn:
                table_columns = {
                    str(row[1]).strip().lower()
                    for row in conn.execute("PRAGMA table_info(apps)").fetchall()
                }
                if not table_columns:
                    return []

                select_columns = ["app_name", "template_id", "host_port"]
                has_app_dir = "app_dir" in table_columns
                has_compose_path = "compose_path" in table_columns
                if has_app_dir:
                    select_columns.append("app_dir")
                if has_compose_path:
                    select_columns.append("compose_path")

                query = f"""
                SELECT {", ".join(select_columns)}
                FROM apps
                WHERE app_name IS NOT NULL AND template_id IS NOT NULL AND host_port IS NOT NULL
                ORDER BY id ASC
                """
                rows = conn.execute(query).fetchall()
        except sqlite3.OperationalError as exc:
            if "no such table" in str(exc).lower():
                return []
            raise

        payload: list[dict[str, Any]] = []
        for row in rows:
            app_name = row[0]
            template_id = row[1]
            host_port = row[2]
            app_dir = row[3] if has_app_dir else None
            compose_path = row[4] if has_compose_path else None

            name = str(app_name).strip()
            template = str(template_id).strip()
            if not name or not template:
                continue
            try:
                port = int(host_port)
            except (TypeError, ValueError):
                continue
            payload.append(
                {
                    "app_name": name,
                    "template_id": template,
                    "host_port": port,
                    "app_dir": str(app_dir or "").strip() or None,
                    "compose_path": str(compose_path or "").strip() or None,
                }
            )
        return payload

    def _resolve_marketplace_compose_path(self, row: dict[str, Any]) -> Path | None:
        app_name = str(row.get("app_name", "")).strip()
        app_dir_raw = str(row.get("app_dir", "")).strip()
        compose_path_raw = str(row.get("compose_path", "")).strip()

        candidates: list[Path] = []
        if compose_path_raw:
            candidates.append(Path(compose_path_raw).expanduser())

        if app_dir_raw:
            candidates.append(Path(app_dir_raw).expanduser() / "docker-compose.yml")

        if app_name:
            candidates.append(self._apps_dir() / app_name / "docker-compose.yml")

        seen: set[str] = set()
        for candidate in candidates:
            key = str(candidate)
            if key in seen:
                continue
            seen.add(key)
            if candidate.exists() and candidate.is_file():
                return candidate
        return None

    @staticmethod
    def _read_env_file(path: Path) -> dict[str, str]:
        if not path.exists() or not path.is_file():
            return {}
        from app.services.docker_service import parse_env_payload

        return {
            k: v for k, v in parse_env_payload(path.read_text(encoding="utf-8")).items() if k
        }

    @staticmethod
    def _parse_named_volume_specs(compose_path: Path) -> list[MarketplaceVolumeSpec]:
        if not compose_path.exists() or not compose_path.is_file():
            return []

        specs: list[MarketplaceVolumeSpec] = []
        seen: set[tuple[str, str]] = set()
        for raw_line in compose_path.read_text(encoding="utf-8").splitlines():
            stripped = raw_line.strip()
            if not stripped.startswith("-"):
                continue

            entry = stripped[1:].strip().strip("'").strip('"')
            if ":" not in entry:
                continue
            source, target = entry.split(":", 1)
            source = source.strip()
            target = target.strip()
            if not source or not target.startswith("/"):
                continue
            if "/" in source or "\\" in source:
                continue

            key = (source, target)
            if key in seen:
                continue
            seen.add(key)
            volume_spec: MarketplaceVolumeSpec = {"name": source, "mount_path": target}
            specs.append(volume_spec)
        return specs


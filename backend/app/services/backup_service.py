"""Backup service for config-only and full (with Docker volumes) backups."""

from __future__ import annotations

import json
import shutil
import sqlite3
import subprocess
from contextlib import ExitStack, closing
from datetime import UTC, datetime
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any

import docker

from app.config import settings
from app.services.backup_archive import BackupArchiveMixin
from app.services.backup_marketplace_restore import BackupMarketplaceRestoreMixin
from app.services.backup_volumes import BackupVolumesMixin
from app.services.marketplace_service import _deploy_with_docker_sdk
from app.services.restore_transaction import RestoreTransaction
from app.services.setup_service import apply_runtime_handover, resolve_env_paths

__all__ = [
    "BackupService",
    "_deploy_with_docker_sdk",
    "docker",
    "settings",
    "subprocess",
]


class BackupService(BackupArchiveMixin, BackupVolumesMixin, BackupMarketplaceRestoreMixin):
    """Create, list, delete, and restore configuration backups."""

    MANIFEST_PATH = "manifest.json"
    FORMAT_VERSION = 1
    BACKUP_TYPE_CONFIG_ONLY = "config-only"
    BACKUP_TYPE_FULL = "full-with-volumes"
    VOLUME_HELPER_MOUNT_PATH = "/backup-volume"

    def __init__(self) -> None:
        self._backend_root = Path(__file__).resolve().parents[2]
        self._backup_dir = Path(settings.BACKUP_DIR).expanduser().resolve()
        self._backup_dir.mkdir(parents=True, exist_ok=True)

    def create_backup(self, include_volumes: bool = False, *, prefix: str = "") -> Path:
        """Create one backup archive and return its path."""
        timestamp = datetime.now(UTC).strftime("%Y%m%d_%H%M%S")
        backup_kind = "full" if include_volumes else "config"
        archive_path = self._unique_archive_path(f"{prefix}{backup_kind}-backup-{timestamp}.tar.gz")

        with TemporaryDirectory(prefix=f"{backup_kind}-backup-stage-") as tmp:
            stage_root = Path(tmp)
            checksums: dict[str, str] = {}

            database_archive_path = self._stage_database_snapshot(stage_root, checksums)
            apps_archive_path = self._stage_apps(stage_root, checksums)
            config_archive_paths = self._stage_config_files(stage_root, checksums)
            backup_type = self.BACKUP_TYPE_CONFIG_ONLY
            volumes: dict[str, Any] | None = None

            if include_volumes:
                volumes = self._stage_volumes(stage_root, checksums)
                backup_type = self.BACKUP_TYPE_FULL

            manifest: dict[str, Any] = {
                "format_version": self.FORMAT_VERSION,
                "backup_type": backup_type,
                "created_at": datetime.now(UTC).isoformat(),
                "database_archive_path": database_archive_path,
                "apps_archive_path": apps_archive_path,
                "config_archive_paths": config_archive_paths,
                "checksums": checksums,
            }
            if volumes is not None:
                manifest["volumes"] = volumes

            (stage_root / self.MANIFEST_PATH).write_text(
                json.dumps(manifest, indent=2, sort_keys=True),
                encoding="utf-8",
            )
            self._pack_tar_gz(stage_root, archive_path)

        return archive_path

    def list_backups(self) -> list[dict[str, Any]]:
        """Return known backup archives in descending mtime order."""
        payload: list[dict[str, Any]] = []
        for item in self._backup_dir.glob("*.tar.gz"):
            if not item.is_file():
                continue
            stat = item.stat()
            payload.append(
                {
                    "filename": item.name,
                    "size_bytes": int(stat.st_size),
                    "updated_at": datetime.fromtimestamp(stat.st_mtime, tz=UTC).isoformat(),
                }
            )

        payload.sort(key=lambda row: row["updated_at"], reverse=True)
        return payload

    def get_backup_path(self, filename: str) -> Path:
        """Resolve and validate one archive path for download."""
        safe_name = self._validate_archive_name(filename)
        target = self._backup_dir / safe_name
        if not target.exists() or not target.is_file():
            raise ValueError("Backup not found")
        return target

    def delete_backup(self, filename: str) -> None:
        """Delete one archive by filename."""
        target = self.get_backup_path(filename)
        target.unlink()

    def prune_scheduled_backups(self, retention_count: int) -> int:
        """Keep at most ``retention_count`` newest auto-* backup archives."""
        keep = max(int(retention_count), 1)
        auto_files = [
            item
            for item in self._backup_dir.glob("auto-*.tar.gz")
            if item.is_file()
        ]
        auto_files.sort(key=lambda p: p.stat().st_mtime, reverse=True)
        removed = 0
        for stale in auto_files[keep:]:
            try:
                stale.unlink()
                removed += 1
            except OSError:
                pass
        return removed

    def restore_backup(self, archive_path: Path) -> dict[str, Any]:
        """Restore config files and optional Docker volumes from one backup archive."""
        if not archive_path.exists() or not archive_path.is_file():
            raise ValueError("Backup archive not found")

        with TemporaryDirectory(prefix="config-backup-restore-") as tmp:
            extract_root = Path(tmp) / "payload"
            extract_root.mkdir(parents=True, exist_ok=True)

            self._extract_tar_safely(archive_path, extract_root)
            manifest = self._load_and_validate_manifest(extract_root)
            self._verify_checksums(extract_root, manifest["checksums"])

            restored: dict[str, Any] = {
                "database": False,
                "apps_dir": False,
                "config_files": [],
                "volumes": [],
            }

            with ExitStack() as resources:
                txn = RestoreTransaction(self.backup_dir())
                resources.callback(txn.close)
                database = manifest.get("database_archive_path")
                apps = manifest.get("apps_archive_path")
                if database:
                    source = self._archive_member(extract_root, database, directory=False)
                    txn.prepare_path(source, self._resolve_database_path(), "db")
                    restored["database"] = True
                if apps:
                    source = self._archive_member(extract_root, apps, directory=True)
                    txn.prepare_path(source, self._apps_dir(), "dir")
                    restored["apps_dir"] = True
                config_paths = manifest.get("config_archive_paths")
                targets = self._config_target_map()
                if not isinstance(config_paths, list) or not all(
                    isinstance(rel, str) and rel in targets for rel in config_paths
                ):
                    raise ValueError("Invalid backup configuration file list")
                for rel in dict.fromkeys(config_paths):
                    source = self._archive_member(extract_root, rel, directory=False)
                    txn.prepare_path(source, targets[rel], "file")
                    restored["config_files"].append(str(targets[rel]))
                if manifest.get("backup_type") == self.BACKUP_TYPE_FULL:
                    restored["volumes"] = self._prepare_volumes(extract_root, manifest,
                                                               txn, resources)
                txn.apply()

            # Reload Caddy if any Caddy configuration file was restored.
            if any("caddy" in str(path).lower() for path in restored["config_files"]):
                try:
                    apply_runtime_handover()
                except Exception:
                    pass

            marketplace_restore: dict[str, list[str]] = {"restored": [], "errors": []}
            if restored["database"] and restored["apps_dir"]:
                db_target = self._resolve_database_path()
                marketplace_restore = self._restore_marketplace_apps_from_backup_database(db_target)
            restored["marketplace_apps"] = marketplace_restore["restored"]
            if marketplace_restore["errors"]:
                restored["marketplace_app_errors"] = marketplace_restore["errors"]

            message = "Backup restored successfully"
            if marketplace_restore["errors"]:
                message = "Backup restored with warnings"

            return {
                "status": "ok",
                "message": message,
                "restored": restored,
            }

    def backup_dir(self) -> Path:
        """Return backup directory path."""
        return self._backup_dir

    def _resolve_database_path(self) -> Path:
        url = settings.DATABASE_URL.strip()
        sqlite_prefixes = ("sqlite+aiosqlite:///", "sqlite:///")

        db_fragment = ""
        for prefix in sqlite_prefixes:
            if url.startswith(prefix):
                db_fragment = url[len(prefix) :]
                break

        if not db_fragment:
            raise ValueError("Only sqlite DATABASE_URL is supported by backup")

        candidate = Path(db_fragment).expanduser()
        if candidate.is_absolute():
            return candidate.resolve()
        return (self._backend_root / candidate).resolve()

    def _apps_dir(self) -> Path:
        return Path(settings.MARKETPLACE_APPS_DIR).expanduser().resolve()

    def _config_target_map(self) -> dict[str, Path]:
        project_env, backend_env = resolve_env_paths()
        caddy = project_env.parent / "caddy"
        return {
            "config/backend.env": backend_env,
            "config/project.env": project_env,
            "config/caddy.generated_globals.caddy": caddy / "generated_globals.caddy",
            "config/caddy.generated_site.caddy": caddy / "generated_site.caddy",
            "config/caddy.marketplace_apps.caddy": caddy / "marketplace_apps.caddy",
        }

    def _stage_database_snapshot(self, stage_root: Path, checksums: dict[str, str]) -> str | None:
        source_db = self._resolve_database_path()
        if not source_db.exists() or not source_db.is_file():
            return None

        target_rel = Path("db") / source_db.name
        target_file = stage_root / target_rel
        target_file.parent.mkdir(parents=True, exist_ok=True)

        with (
            closing(sqlite3.connect(source_db)) as src,
            closing(sqlite3.connect(target_file)) as dst,
        ):
            src.backup(dst)

        checksums[target_rel.as_posix()] = self._sha256(target_file)
        return target_rel.as_posix()

    def _stage_apps(self, stage_root: Path, checksums: dict[str, str]) -> str | None:
        source_apps = self._apps_dir()
        if not source_apps.exists() or not source_apps.is_dir():
            return None

        target_rel = Path("apps")
        target_dir = stage_root / target_rel
        if target_dir.exists():
            shutil.rmtree(target_dir)
        shutil.copytree(
            source_apps,
            target_dir,
            symlinks=True,
            ignore=shutil.ignore_patterns(".locks", ".deploy-*"),
        )

        for file in target_dir.rglob("*"):
            if file.is_file():
                rel = file.relative_to(stage_root).as_posix()
                checksums[rel] = self._sha256(file)

        return target_rel.as_posix()

    def _stage_config_files(self, stage_root: Path, checksums: dict[str, str]) -> list[str]:
        archived: list[str] = []
        for rel_path, source_path in self._config_target_map().items():
            if not source_path.exists() or not source_path.is_file():
                continue
            target = stage_root / rel_path
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source_path, target)
            checksums[rel_path] = self._sha256(target)
            archived.append(rel_path)
        return archived


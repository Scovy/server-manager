"""Backup archive packing, safe extraction, manifest, and checksum helpers."""

from __future__ import annotations

import hashlib
import json
import shutil
import tarfile
from pathlib import Path
from typing import Any


class BackupArchiveMixin:
    MANIFEST_PATH: str
    FORMAT_VERSION: int
    BACKUP_TYPE_CONFIG_ONLY: str
    BACKUP_TYPE_FULL: str
    _backup_dir: Path

    @staticmethod
    def _archive_member(root: Path, name: Any, *, directory: bool) -> Path:
        if not isinstance(name, str) or not name or Path(name).is_absolute():
            raise ValueError("Invalid archive member")
        path = (root / name).resolve()
        if path == root.resolve() or not path.is_relative_to(root.resolve()):
            raise ValueError("Archive member outside backup")
        exists = path.is_dir() if directory else path.is_file()
        if not exists:
            raise ValueError(f"Missing archive member: {name}")
        return path


    @staticmethod
    def _resolve_extracted_root(extract_root: Path) -> Path:
        children = list(extract_root.iterdir())
        if len(children) == 1 and children[0].is_dir():
            return children[0]
        return extract_root

    @staticmethod
    def _sha256(path: Path) -> str:
        digest = hashlib.sha256()
        with path.open("rb") as handle:
            while True:
                chunk = handle.read(1024 * 1024)
                if not chunk:
                    break
                digest.update(chunk)
        return digest.hexdigest()

    @staticmethod
    def _pack_tar_gz(source_dir: Path, destination: Path) -> None:
        with tarfile.open(destination, "w:gz") as tar:
            for item in sorted(source_dir.rglob("*")):
                arcname = item.relative_to(source_dir)
                tar.add(item, arcname=arcname, recursive=False)

    @staticmethod
    def _extract_tar_safely(archive_path: Path, destination: Path) -> None:
        destination_abs = destination.resolve()
        try:
            with tarfile.open(archive_path, "r:*") as tar:
                members = tar.getmembers()
                if sum(member.size for member in members) > shutil.disk_usage(destination).free:
                    raise ValueError("Insufficient disk space to extract backup")
                for member in members:
                    target = (destination / member.name).resolve()
                    if not target.is_relative_to(destination_abs):
                        raise ValueError("Backup archive contains unsafe file paths")
                tar.extractall(path=destination, filter="data")
                if any(m.issym() and not (destination / m.name).is_symlink() for m in members):
                    raise ValueError("The destination filesystem could not preserve symbolic links")
        except tarfile.TarError as exc:
            raise ValueError("Backup archive contains unsafe file paths") from exc

    def _load_and_validate_manifest(self, extract_root: Path) -> dict[str, Any]:
        manifest_path = extract_root / self.MANIFEST_PATH
        if not manifest_path.exists() or not manifest_path.is_file():
            raise ValueError("Backup manifest not found")

        try:
            payload = json.loads(manifest_path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as exc:
            raise ValueError("Backup manifest is invalid JSON") from exc

        if not isinstance(payload, dict):
            raise ValueError("Backup manifest has invalid structure")
        if payload.get("format_version") != self.FORMAT_VERSION:
            raise ValueError("Backup format version is not supported")

        backup_type = payload.get("backup_type")
        if backup_type not in {self.BACKUP_TYPE_CONFIG_ONLY, self.BACKUP_TYPE_FULL}:
            raise ValueError("Backup type is not supported")

        checksums = payload.get("checksums")
        if not isinstance(checksums, dict):
            raise ValueError("Backup manifest is missing checksums")

        return payload

    def _verify_checksums(self, extract_root: Path, checksums: dict[str, Any]) -> None:
        files = {p.relative_to(extract_root).as_posix() for p in extract_root.rglob("*")
                 if p.is_file() and p != extract_root / self.MANIFEST_PATH}
        if files != set(checksums):
            raise ValueError("Backup file list does not match manifest checksums")
        for rel_path, expected in checksums.items():
            if not isinstance(rel_path, str) or not isinstance(expected, str):
                raise ValueError("Backup checksums section is invalid")
            candidate = (extract_root / rel_path).resolve()
            if not candidate.is_relative_to(extract_root.resolve()):
                raise ValueError("Backup checksum entry points outside archive")
            if not candidate.exists() or not candidate.is_file():
                raise ValueError(f"Missing file declared in checksums: {rel_path}")
            actual = self._sha256(candidate)
            if actual.lower() != expected.lower():
                raise ValueError(f"Checksum mismatch for {rel_path}")

    def _unique_archive_path(self, filename: str) -> Path:
        candidate = self._backup_dir / filename
        if not candidate.exists():
            return candidate

        stem = filename[:-7] if filename.endswith(".tar.gz") else filename
        suffix = ".tar.gz"
        index = 1
        while True:
            trial = self._backup_dir / f"{stem}-{index}{suffix}"
            if not trial.exists():
                return trial
            index += 1

    @staticmethod
    def _validate_archive_name(filename: str) -> str:
        candidate = filename.strip()
        if not candidate or candidate != Path(candidate).name:
            raise ValueError("Invalid backup filename")
        if not candidate.endswith(".tar.gz"):
            raise ValueError("Only .tar.gz backup archives are supported")
        return candidate

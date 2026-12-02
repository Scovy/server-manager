"""Docker volume staging and transactional restore helpers for BackupService."""

from __future__ import annotations

import os
import re
import shutil
import tarfile
from collections.abc import Iterable
from contextlib import ExitStack
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any

from docker.errors import APIError, DockerException, NotFound

from app.services.docker_mounts import backend_container, panel_data_volume
from app.services.restore_transaction import Change, RestoreTransaction


def _bs() -> Any:
    from app.services import backup_service

    return backup_service


class BackupVolumesMixin:
    VOLUME_HELPER_MOUNT_PATH: str
    _sha256: Any
    _archive_member: Any
    _pack_tar_gz: Any
    _extract_tar_safely: Any
    _resolve_extracted_root: Any

    def _stage_volumes(self, stage_root: Path, checksums: dict[str, str]) -> dict[str, Any]:
        try:
            client = _bs().docker.from_env()
        except DockerException as exc:
            raise ValueError(f"Docker unavailable for volume backup: {exc}") from exc

        volumes_payload: list[dict[str, Any]] = []
        helper_image: str | None = None
        try:
            own_volume = panel_data_volume(client)
            for volume in client.volumes.list():
                name = str(getattr(volume, "name", "")).strip()
                if not name or "/" in name or name == own_volume:
                    continue

                mountpoint_raw = str(volume.attrs.get("Mountpoint", "")).strip()
                mountpoint = Path(mountpoint_raw)
                target_rel = Path("volumes") / name
                target_dir = stage_root / target_rel
                if target_dir.exists():
                    shutil.rmtree(target_dir)

                copied = False
                if mountpoint_raw and mountpoint.exists() and mountpoint.is_dir():
                    try:
                        shutil.copytree(mountpoint, target_dir)
                        copied = True
                    except OSError:
                        if target_dir.exists():
                            shutil.rmtree(target_dir)

                if not copied:
                    if helper_image is None:
                        helper_image = self._resolve_volume_helper_image(client)
                    self._copy_volume_with_helper(client, helper_image, name, target_dir)

                for file in target_dir.rglob("*"):
                    if file.is_file():
                        rel = file.relative_to(stage_root).as_posix()
                        checksums[rel] = self._sha256(file)

                volumes_payload.append(
                    {
                        "name": name,
                        "driver": str(volume.attrs.get("Driver", "local") or "local"),
                        "labels": volume.attrs.get("Labels") or {},
                        "archive_path": target_rel.as_posix(),
                    }
                )
        except APIError as exc:
            raise ValueError(f"Docker API error during volume backup: {exc.explanation}") from exc
        except OSError as exc:
            raise ValueError(f"Failed to backup Docker volumes: {exc}") from exc
        finally:
            client.close()

        return {
            "items": volumes_payload,
        }

    def _prepare_volumes(
        self, root: Path, manifest: dict[str, Any], txn: RestoreTransaction, resources: ExitStack
    ) -> list[str]:
        section = manifest.get("volumes")
        if not isinstance(section, dict) or not isinstance(section.get("items"), list):
            raise ValueError("Invalid volume metadata")
        if not section["items"]:
            return []
        client = _bs().docker.from_env()
        resources.callback(client.close)
        own = panel_data_volume(client)
        entries: dict[str, tuple[dict[str, Any], Path]] = {}
        for item in section["items"]:
            if not isinstance(item, dict):
                raise ValueError("Invalid volume entry")
            name = item.get("name")
            if not isinstance(name, str) or not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_.-]*", name):
                raise ValueError("Invalid volume name")
            if name == own:
                continue
            if name in entries:
                raise ValueError(f"Duplicate volume: {name}")
            entries[name] = (item, self._archive_member(root, item.get("archive_path"),
                                                        directory=True))
        if not entries:
            return []
        image = self._resolve_volume_helper_image(client)
        self_container_id: str | None = None
        try:
            self_container_id = str(backend_container(client).id)
        except Exception:
            self_container_id = None
        paused = set()
        for name in entries:
            for container in client.containers.list(filters={"volume": name}):
                if container.id in paused or container.status != "running":
                    continue
                is_self = (
                    (self_container_id is not None and container.id == self_container_id)
                    or container.id.startswith(os.environ.get("HOSTNAME", "") or "!")
                )
                if is_self:
                    raise ValueError("Cannot pause the backend during restore")
                container.pause()
                resources.callback(container.unpause)
                paused.add(container.id)
        for name, (item, directory) in entries.items():
            incoming = txn.directory / f"new-volume-{name}.tar"
            with tarfile.open(incoming, "w") as tar:
                for child in sorted(directory.iterdir()):
                    tar.add(child, arcname=child.name)
            self._prepare_volume(client, image, name, item, incoming, txn, resources)
        return list(entries)

    def _prepare_volume(
        self, client: Any, image: str, name: str, item: dict[str, Any], incoming: Path,
        txn: RestoreTransaction, resources: ExitStack,
    ) -> None:
        try:
            client.volumes.get(name)
            existed = True
        except NotFound:
            existed = False
        previous = txn.directory / f"previous-volume-{name}.tar"
        # For a missing volume the helper is prepared before any live contents change.
        # Remove this newly created resource if this or any later preparation fails.
        keep = [existed]
        if not existed:
            volume = client.volumes.create(name=name, driver=item.get("driver") or "local",
                                           labels=item.get("labels") or {})

            def remove_unused() -> None:
                if not keep[0]:
                    volume.remove()

            resources.callback(remove_unused)
        helper = self._create_volume_helper_container(client, image, name, "rw")
        resources.callback(self._remove_helper_container, helper)
        mount = self.VOLUME_HELPER_MOUNT_PATH
        if existed:
            stream, _ = helper.get_archive(f"{mount}/.")
            with previous.open("wb") as handle:
                for chunk in stream:
                    handle.write(chunk)
        capacity = helper.exec_run(["sh", "-ec", 'df -Pk "$1" | tail -1; du -sk "$1"',
                                    "capacity", mount])
        if capacity.exit_code:
            raise ValueError(f"Cannot check disk space for volume {name}")
        disk, used = capacity.output.decode().splitlines()
        available = (int(disk.split()[-3]) + int(used.split()[0])) * 1024
        if available < incoming.stat().st_size:
            raise ValueError(f"Insufficient disk space for volume {name}")

        def replace(tar_path: Path) -> None:
            clear = helper.exec_run(["sh", "-ec", 'find "$1" -mindepth 1 -maxdepth 1 '
                                     '-exec rm -rf -- {} +', "restore", mount])
            if clear.exit_code:
                raise ValueError(f"Cannot clear volume {name}")
            with tar_path.open("rb") as handle:
                if not helper.put_archive(mount, handle):
                    raise ValueError(f"Cannot restore volume {name}")

        def apply() -> None:
            replace(incoming)
            keep[0] = True

        def undo() -> None:
            if existed:
                replace(previous)
            else:
                keep[0] = False

        txn.changes.append(
            Change(f"volume:{name}", previous.name if existed else None, apply, undo)
        )


    def _resolve_volume_helper_image(self, client: Any) -> str:
        current_container_id = os.environ.get("HOSTNAME", "").strip()
        if current_container_id:
            try:
                current_container = client.containers.get(current_container_id)
                image_id = str(getattr(current_container.image, "id", "")).strip()
                if image_id:
                    return image_id
            except (APIError, NotFound):
                pass

        try:
            for container in client.containers.list():
                image_id = str(getattr(container.image, "id", "")).strip()
                if image_id:
                    return image_id
        except APIError:
            pass

        try:
            for image in client.images.list():
                image_id = str(getattr(image, "id", "")).strip()
                if image_id:
                    return image_id
        except APIError:
            pass

        raise ValueError("Could not determine a helper Docker image for volume transfer")

    def _copy_volume_with_helper(
        self,
        client: Any,
        helper_image: str,
        volume_name: str,
        destination: Path,
    ) -> None:
        helper = self._create_volume_helper_container(
            client=client,
            helper_image=helper_image,
            volume_name=volume_name,
            mount_mode="ro",
        )
        try:
            archive_stream, _ = helper.get_archive(self.VOLUME_HELPER_MOUNT_PATH)
            self._extract_archive_stream_to_directory(archive_stream, destination)
        except APIError as exc:
            raise ValueError(
                f"Docker API error while reading volume {volume_name}: {exc.explanation}"
            ) from exc
        finally:
            self._remove_helper_container(helper)

    def _create_volume_helper_container(
        self,
        client: Any,
        helper_image: str,
        volume_name: str,
        mount_mode: str,
    ) -> Any:
        try:
            helper = client.containers.create(
                image=helper_image,
                entrypoint=["sh", "-c"],
                command=["exec sleep 86400"],
                network_disabled=True,
                volumes={
                    volume_name: {
                        "bind": self.VOLUME_HELPER_MOUNT_PATH,
                        "mode": mount_mode,
                    }
                },
                detach=True,
            )
            helper.start()
            return helper
        except APIError as exc:
            raise ValueError(
                f"Docker API error while preparing helper container for {volume_name}: "
                f"{exc.explanation}"
            ) from exc

    @staticmethod
    def _remove_helper_container(container: Any) -> None:
        try:
            container.remove(force=True)
        except (APIError, DockerException):
            pass

    def _extract_archive_stream_to_directory(
        self, archive_stream: Iterable[bytes], destination: Path
    ) -> None:
        with TemporaryDirectory(prefix="backup-volume-extract-") as tmp:
            tmp_root = Path(tmp)
            archive_path = tmp_root / "volume.tar"
            with archive_path.open("wb") as handle:
                for chunk in archive_stream:
                    handle.write(chunk)

            extract_root = tmp_root / "extracted"
            extract_root.mkdir(parents=True, exist_ok=True)
            self._extract_tar_safely(archive_path, extract_root)

            source_root = self._resolve_extracted_root(extract_root)
            if destination.exists():
                shutil.rmtree(destination)
            shutil.copytree(source_root, destination)


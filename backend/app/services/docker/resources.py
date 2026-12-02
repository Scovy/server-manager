"""Docker volumes, host disks, networks, and images mixin."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

import psutil
from docker.errors import APIError, NotFound


class ResourcesMixin:
    client: Any

    PROTECTED_NETWORKS = {"bridge", "host", "none"}
    _VOLUME_NAME_PATTERN = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9_.-]{1,127}$")
    _ANONYMOUS_VOLUME_PATTERN = re.compile(r"^[a-f0-9]{32,64}$")
    _IGNORED_DISK_FSTYPES = {
        "autofs",
        "cgroup",
        "cgroup2",
        "configfs",
        "debugfs",
        "devtmpfs",
        "fusectl",
        "mqueue",
        "nsfs",
        "overlay",
        "proc",
        "pstore",
        "securityfs",
        "squashfs",
        "sysfs",
        "tmpfs",
        "tracefs",
    }
    _IGNORED_DISK_PREFIXES = (
        "/proc",
        "/run",
        "/snap",
        "/sys",
        "/var/lib/docker/overlay2",
    )

    def list_volumes(self) -> list[dict[str, Any]]:
        """List docker volumes with accurate usage counts, owners, and sizes."""
        volumes = self.client.volumes.list()
        rows = [self._serialize_volume(volume) for volume in volumes]
        by_name = {str(row.get("name", "")): row for row in rows}

        # Populate exact size/ref_count from Docker /system/df when available.
        try:
            df_data = self.client.df()
            for entry in (df_data or {}).get("Volumes") or []:
                vol_name = str(entry.get("Name", ""))
                row = by_name.get(vol_name)
                if row is None:
                    continue
                usage = entry.get("UsageData") or {}
                size_val = int(usage.get("Size", 0) or 0)
                if size_val > 0:
                    row["size_bytes"] = size_val
                df_refs = int(usage.get("RefCount", 0) or 0)
                if df_refs > int(row.get("ref_count", 0) or 0):
                    row["ref_count"] = df_refs
        except Exception:
            pass

        for container in self.client.containers.list(all=True):
            owner = self._volume_owner_label(container)
            mounts = container.attrs.get("Mounts", []) if hasattr(container, "attrs") else []
            for mount in mounts:
                if mount.get("Type") != "volume":
                    continue
                volume_name = str(mount.get("Name", ""))
                if not volume_name or volume_name not in by_name:
                    continue

                used_by = by_name[volume_name].setdefault("used_by", [])
                if isinstance(used_by, list) and owner not in used_by:
                    used_by.append(owner)

        for row in rows:
            used_by = row.get("used_by") or []
            ref_count = max(int(row.get("ref_count", 0) or 0), len(used_by))
            row["ref_count"] = ref_count
            row["in_use"] = ref_count > 0

        return [row for row in rows if not self._is_hidden_volume(row)]

    def create_volume(
        self,
        volume_name: str,
        labels: dict[str, str] | None = None,
    ) -> dict[str, Any]:
        """Create a named docker volume.

        Raises:
            ValueError: If name is invalid or volume already exists.
        """
        candidate = volume_name.strip()
        if not self._VOLUME_NAME_PATTERN.fullmatch(candidate):
            raise ValueError(
                "Volume name must be 2-128 chars and contain only letters, numbers, ., _, -"
            )

        try:
            self.client.volumes.get(candidate)
            raise ValueError("Volume already exists")
        except NotFound:
            pass

        try:
            volume = self.client.volumes.create(name=candidate, labels=labels or {})
        except APIError as exc:
            raise ValueError(f"Docker API error: {exc.explanation}") from exc

        return self._serialize_volume(volume)

    def list_disks(self) -> list[dict[str, Any]]:
        """List host disk partitions and usage statistics."""
        partitions = psutil.disk_partitions(all=False)
        deduped: dict[tuple[str, str, int, int, int], dict[str, Any]] = {}
        for part in partitions:
            if self._should_skip_partition(part):
                continue

            mountpoint = part.mountpoint
            try:
                usage = psutil.disk_usage(mountpoint)
            except OSError:
                continue

            row = {
                "device": part.device,
                "mountpoint": mountpoint,
                "fstype": part.fstype,
                "opts": part.opts,
                "total_bytes": int(usage.total),
                "used_bytes": int(usage.used),
                "free_bytes": int(usage.free),
                "percent": float(usage.percent),
            }

            key = (
                str(part.device),
                str(part.fstype),
                int(usage.total),
                int(usage.used),
                int(usage.free),
            )
            existing = deduped.get(key)
            if existing is None or len(mountpoint) < len(str(existing["mountpoint"])):
                deduped[key] = row

        rows = list(deduped.values())
        rows.sort(key=lambda row: str(row.get("mountpoint", "")))
        return rows

    def remove_volume(self, volume_name: str) -> None:
        """Remove a docker volume by name."""
        try:
            volume = self.client.volumes.get(volume_name)
            ref_count = int((volume.attrs.get("UsageData") or {}).get("RefCount", 0))
            if ref_count > 0:
                raise ValueError("Volume is in use and cannot be removed")
            # Docker /volumes/{name} leaves UsageData null; verify container mounts directly.
            for container in self.client.containers.list(all=True):
                mounts = container.attrs.get("Mounts", []) if hasattr(container, "attrs") else []
                if any(
                    m.get("Type") == "volume" and str(m.get("Name", "")) == volume_name
                    for m in mounts
                ):
                    raise ValueError("Volume is in use and cannot be removed")
            volume.remove(force=False)
        except NotFound as exc:
            raise ValueError("Volume not found") from exc
        except APIError as exc:
            raise ValueError(f"Docker API error: {exc.explanation}") from exc

    @staticmethod
    def _serialize_volume(volume: Any) -> dict[str, Any]:
        usage = volume.attrs.get("UsageData") or {}
        labels = volume.attrs.get("Labels") or {}
        ref_count = int(usage.get("RefCount", 0))
        compose_project = str(labels.get("com.docker.compose.project", "") or "")
        compose_volume = str(labels.get("com.docker.compose.volume", "") or "")
        app_hint = (
            f"{compose_project}/{compose_volume}"
            if compose_project and compose_volume
            else compose_project
        )
        return {
            "name": volume.name,
            "driver": volume.attrs.get("Driver", ""),
            "mountpoint": volume.attrs.get("Mountpoint", ""),
            "scope": volume.attrs.get("Scope", ""),
            "labels": labels,
            "created_at": volume.attrs.get("CreatedAt", ""),
            "size_bytes": int(usage.get("Size", 0) or 0),
            "ref_count": ref_count,
            "in_use": ref_count > 0,
            "app_hint": app_hint,
            "used_by": [],
        }

    @staticmethod
    def _volume_owner_label(container: Any) -> str:
        labels = container.attrs.get("Config", {}).get("Labels", {}) or {}
        project = str(labels.get("com.docker.compose.project", "") or "")
        service = str(labels.get("com.docker.compose.service", "") or "")
        if project and service:
            return f"{project}/{service}"
        if service:
            return service
        return str(getattr(container, "name", "") or "unknown")

    @classmethod
    def _is_hidden_volume(cls, volume: dict[str, Any]) -> bool:
        name = str(volume.get("name", ""))
        labels = volume.get("labels") or {}
        ref_count = int(volume.get("ref_count", 0) or 0)
        return bool(cls._ANONYMOUS_VOLUME_PATTERN.fullmatch(name) and ref_count == 0 and not labels)

    @classmethod
    def _should_skip_partition(cls, part: Any) -> bool:
        mountpoint = str(getattr(part, "mountpoint", ""))
        fstype = str(getattr(part, "fstype", ""))

        if not mountpoint or not Path(mountpoint).is_dir():
            return True
        if fstype in cls._IGNORED_DISK_FSTYPES:
            return True
        return any(
            mountpoint == prefix or mountpoint.startswith(f"{prefix}/")
            for prefix in cls._IGNORED_DISK_PREFIXES
        )

    def list_networks(self) -> list[dict[str, Any]]:
        """List docker networks with accurate attached-container counts."""
        networks = self.client.networks.list()

        # Docker Engine's /networks list often omits the Containers map; tally
        # memberships in a single containers.list(all=True) pass.
        attached_by_id: dict[str, set[str]] = {}
        attached_by_name: dict[str, set[str]] = {}
        try:
            for container in self.client.containers.list(all=True):
                cid = str(getattr(container, "id", "") or getattr(container, "short_id", ""))
                net_map = (
                    container.attrs.get("NetworkSettings", {}).get("Networks") or {}
                    if hasattr(container, "attrs")
                    else {}
                )
                for net_name, net_info in net_map.items():
                    attached_by_name.setdefault(str(net_name), set()).add(cid)
                    net_id = str((net_info or {}).get("NetworkID") or "")
                    if net_id:
                        attached_by_id.setdefault(net_id, set()).add(cid)
        except Exception:
            pass

        payload: list[dict[str, Any]] = []
        for network in networks:
            name = network.name
            direct_attached = len((network.attrs.get("Containers") or {}).keys())
            scanned_attached = len(
                attached_by_id.get(network.id, set()) | attached_by_name.get(name, set())
            )
            attached = max(direct_attached, scanned_attached)
            is_protected = name in self.PROTECTED_NETWORKS
            payload.append(
                {
                    "id": network.id[:12],
                    "name": name,
                    "driver": network.attrs.get("Driver", ""),
                    "scope": network.attrs.get("Scope", ""),
                    "containers": attached,
                    "labels": network.attrs.get("Labels") or {},
                    "protected": is_protected,
                }
            )
        return payload

    def remove_network(self, network_id: str) -> None:
        """Remove a docker network by id or name."""
        try:
            network = self.client.networks.get(network_id)
            if network.name in self.PROTECTED_NETWORKS:
                raise ValueError("Protected docker network cannot be removed")
            attached = len((network.attrs.get("Containers") or {}).keys())
            if attached > 0:
                raise ValueError("Network has attached containers and cannot be removed")
            network.remove()
        except NotFound as exc:
            raise ValueError("Network not found") from exc
        except APIError as exc:
            raise ValueError(f"Docker API error: {exc.explanation}") from exc

    def list_images(self) -> list[dict[str, Any]]:
        """List Docker images with sizes, tags, and container usage status."""
        used_image_ids: set[str] = set()
        used_image_names: set[str] = set()
        try:
            for container in self.client.containers.list(all=True):
                raw_id = str(container.attrs.get("Image") or "")
                if raw_id:
                    used_image_ids.add(raw_id)
                    used_image_ids.add(raw_id.removeprefix("sha256:")[:12])
                cfg_img = str((container.attrs.get("Config") or {}).get("Image") or "")
                if cfg_img:
                    used_image_names.add(cfg_img)
        except Exception:
            pass

        rows: list[dict[str, Any]] = []
        for image in self.client.images.list():
            full_id = str(getattr(image, "id", "") or "")
            short_id = full_id.removeprefix("sha256:")[:12]
            tags = list(getattr(image, "tags", None) or [])
            attrs = getattr(image, "attrs", None) or {}
            in_use = (
                full_id in used_image_ids
                or short_id in used_image_ids
                or any(tag in used_image_names for tag in tags)
            )
            rows.append(
                {
                    "id": short_id,
                    "full_id": full_id,
                    "tags": tags,
                    "size_bytes": int(attrs.get("Size", 0) or 0),
                    "created": str(attrs.get("Created", "") or ""),
                    "in_use": in_use,
                    "dangling": len(tags) == 0,
                }
            )
        rows.sort(key=lambda item: (item["in_use"], item["size_bytes"]), reverse=True)
        return rows

    def remove_image(self, image_id: str, force: bool = False) -> None:
        """Remove an unused Docker image by id or tag."""
        candidate = image_id.strip()
        if not candidate:
            raise ValueError("Image id is required")
        try:
            image = self.client.images.get(candidate)
            if not force:
                for container in self.client.containers.list(all=True):
                    if str(container.attrs.get("Image") or "") == str(image.id):
                        raise ValueError("Image is in use by a container and cannot be removed")
            self.client.images.remove(image=image.id, force=force)
        except NotFound as exc:
            raise ValueError("Image not found") from exc
        except APIError as exc:
            raise ValueError(f"Docker API error: {exc.explanation}") from exc

    def prune_images(self) -> dict[str, Any]:
        """Prune dangling Docker images and return reclaimed disk space."""
        try:
            result = self.client.images.prune(filters={"dangling": True})
        except APIError as exc:
            raise ValueError(f"Docker API error: {exc.explanation}") from exc

        deleted = result.get("ImagesDeleted") or []
        reclaimed = int(result.get("SpaceReclaimed", 0) or 0)
        return {
            "status": "ok",
            "deleted_count": len(deleted),
            "reclaimed_bytes": reclaimed,
        }


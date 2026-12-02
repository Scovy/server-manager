"""Container lifecycle, stats, logs, and serialization mixin."""

from __future__ import annotations

from collections.abc import Iterator
from typing import Any, cast

from docker.errors import APIError, NotFound


class ContainerMixin:
    client: Any

    def list_containers(self, all_containers: bool = True) -> list[dict[str, Any]]:
        """Return summarized container list for UI display."""
        containers = self.client.containers.list(all=all_containers)
        return [self._serialize_container(container) for container in containers]

    def get_container(self, container_id: str) -> dict[str, Any]:
        """Return single container details.

        Raises:
            ValueError: If container does not exist or Docker rejects the call.
        """
        container = self._get_container_or_raise(container_id)
        return self._serialize_container(container, include_details=True)

    def start(self, container_id: str) -> None:
        self._with_container(container_id, lambda c: c.start())

    def stop(self, container_id: str) -> None:
        self._with_container(container_id, lambda c: c.stop())

    def restart(self, container_id: str) -> None:
        self._with_container(container_id, lambda c: c.restart())

    def kill(self, container_id: str) -> None:
        self._with_container(container_id, lambda c: c.kill())

    def remove(self, container_id: str, remove_volumes: bool = False) -> None:
        self._with_container(container_id, lambda c: c.remove(v=remove_volumes, force=False))

    def get_stats(self, container_id: str) -> dict[str, Any]:
        """Return lightweight stats for a single container."""
        container = self._get_container_or_raise(container_id)
        try:
            stats = container.stats(stream=False)
        except APIError as exc:
            raise ValueError(f"Docker API error: {exc.explanation}") from exc
        return {
            "id": container.short_id,
            "name": container.name,
            "status": container.status,
            "cpu_percent": self._calc_container_cpu(stats),
            "memory_usage_mb": round(
                stats.get("memory_stats", {}).get("usage", 0) / (1024 * 1024),
                2,
            ),
            "memory_limit_mb": round(
                stats.get("memory_stats", {}).get("limit", 0) / (1024 * 1024),
                2,
            ),
        }

    def stream_logs_follow(self, container_id: str, tail: int = 200) -> Iterator[bytes]:
        """Yield live container logs as raw bytes from Docker follow stream."""
        container = self._get_container_or_raise(container_id)
        raw = container.logs(
            stream=True,
            follow=True,
            tail=tail,
            timestamps=True,
        )
        return cast(Iterator[bytes], raw)


    def _get_container_or_raise(self, container_id: str):
        try:
            return self.client.containers.get(container_id)
        except NotFound as exc:
            raise ValueError("Container not found") from exc
        except APIError as exc:
            raise ValueError(f"Docker API error: {exc.explanation}") from exc

    def _with_container(self, container_id: str, callback: Any) -> None:
        container = self._get_container_or_raise(container_id)
        try:
            callback(container)
        except APIError as exc:
            raise ValueError(f"Docker API error: {exc.explanation}") from exc

    def _serialize_container(self, container: Any, include_details: bool = False) -> dict[str, Any]:
        config = container.attrs.get("Config") or {}
        labels = config.get("Labels") or {}
        # Read image directly from container attrs to avoid N+1 GET /images/{id}
        # calls and ImageNotFound crashes when an image was pruned.
        image_name = str(config.get("Image") or "")
        if not image_name:
            raw_image = str(container.attrs.get("Image") or "")
            image_name = raw_image.removeprefix("sha256:")[:12] if raw_image else "unknown"
        payload: dict[str, Any] = {
            "id": container.short_id,
            "name": container.name,
            "status": container.status,
            "image": image_name,
            "created": container.attrs.get("Created"),
            "labels": labels,
            "ports": (container.attrs.get("NetworkSettings") or {}).get("Ports") or {},
        }
        if include_details:
            payload["raw"] = {
                "command": config.get("Cmd"),
                "entrypoint": config.get("Entrypoint"),
                "mounts": container.attrs.get("Mounts") or [],
                "env_count": len(config.get("Env") or []),
            }
        return payload


    @staticmethod
    def _calc_container_cpu(stats: dict[str, Any]) -> float:
        """Calculate CPU percentage using shared Docker stats helper."""
        from app.services.metrics_service import calc_container_cpu

        return calc_container_cpu(stats)

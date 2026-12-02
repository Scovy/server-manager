"""Shared WebSocket metrics broadcaster.

Prevents N connected browser tabs from running N independent Docker stats
loops and clobbering process-global psutil.cpu_percent() windows.
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Callable
from typing import Any

from app.services.metrics_service import ContainerStat, ContainerSummary, MetricsSnapshot

logger = logging.getLogger(__name__)


class MetricsBroadcaster:
    """Fans out a single host+container metrics stream to all WS subscribers."""

    def __init__(
        self,
        *,
        get_service: Callable[[], Any],
        get_ws_interval: Callable[[], float],
        get_container_interval: Callable[[], float],
        get_monotonic: Callable[[], float],
    ) -> None:
        self._get_service = get_service
        self._get_ws_interval = get_ws_interval
        self._get_container_interval = get_container_interval
        self._get_monotonic = get_monotonic

        self._subscribers: set[asyncio.Queue[str]] = set()
        self._runner_task: asyncio.Task[None] | None = None
        self._warmed_containers: list[ContainerStat] = []
        self._warmed_summary: ContainerSummary | None = None
        self._warmed_at: float | None = None
        self._latest_snapshot: MetricsSnapshot | None = None
        self._latest_at: float | None = None

    @property
    def latest_snapshot(self) -> MetricsSnapshot | None:
        return self._latest_snapshot

    def latest_fresh_snapshot(self, max_age_seconds: float = 5.0) -> MetricsSnapshot | None:
        if self._latest_snapshot is None or self._latest_at is None:
            return None
        if (self._get_monotonic() - self._latest_at) <= max_age_seconds:
            return self._latest_snapshot
        return None

    async def warm_up(self) -> None:
        """Pre-fetch one container summary during lifespan startup."""
        try:
            snap = await self._get_service().get_snapshot(include_containers=True)
            self._warmed_containers = snap.containers
            self._warmed_summary = snap.container_summary
            self._warmed_at = self._get_monotonic()
            self._latest_snapshot = snap
            self._latest_at = self._warmed_at
        except Exception as exc:
            logger.debug("Initial metrics warm-up failed: %s", exc)

    def subscribe(self) -> asyncio.Queue[str]:
        queue: asyncio.Queue[str] = asyncio.Queue(maxsize=4)
        self._subscribers.add(queue)
        if self._runner_task is None or self._runner_task.done():
            self._runner_task = asyncio.create_task(self._run_loop())
        return queue

    async def unsubscribe(self, queue: asyncio.Queue[str]) -> None:
        self._subscribers.discard(queue)
        if not self._subscribers and self._runner_task is not None:
            task = self._runner_task
            self._runner_task = None
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass

    async def shutdown(self) -> None:
        self._subscribers.clear()
        if self._runner_task is not None:
            task = self._runner_task
            self._runner_task = None
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass
        self._warmed_containers = []
        self._warmed_summary = None
        self._warmed_at = None
        self._latest_snapshot = None
        self._latest_at = None

    def _publish(self, payload: str) -> None:
        for queue in list(self._subscribers):
            if queue.full():
                try:
                    queue.get_nowait()
                except asyncio.QueueEmpty:
                    pass
            try:
                queue.put_nowait(payload)
            except asyncio.QueueFull:
                pass

    async def _run_loop(self) -> None:
        last_containers: list[ContainerStat] = list(self._warmed_containers)
        last_summary: ContainerSummary | None = self._warmed_summary
        last_container_refresh: float | None = self._warmed_at
        container_refresh_task: asyncio.Task[MetricsSnapshot] | None = None

        try:
            service = self._get_service()
            initial = await service.get_snapshot(include_containers=False)
            initial = initial.model_copy(
                update={"containers": last_containers, "container_summary": last_summary}
            )
            self._latest_snapshot = initial
            self._latest_at = self._get_monotonic()
            self._publish(initial.model_dump_json())

            while self._subscribers:
                service = self._get_service()
                now_monotonic = self._get_monotonic()

                if container_refresh_task and container_refresh_task.done():
                    try:
                        container_snapshot = container_refresh_task.result()
                        last_containers = container_snapshot.containers
                        last_summary = container_snapshot.container_summary
                        self._warmed_containers = list(last_containers)
                        self._warmed_summary = last_summary
                    except Exception as exc:
                        last_summary = None
                        logger.debug("Container refresh task failed: %s", exc)
                    finally:
                        last_container_refresh = now_monotonic
                        self._warmed_at = now_monotonic
                        container_refresh_task = None

                if container_refresh_task is None and (
                    last_container_refresh is None
                    or (now_monotonic - last_container_refresh) >= self._get_container_interval()
                ):
                    container_refresh_task = asyncio.create_task(
                        service.get_snapshot(include_containers=True)
                    )

                snapshot = await service.get_snapshot(include_containers=False)
                snapshot = snapshot.model_copy(
                    update={"containers": last_containers, "container_summary": last_summary}
                )
                self._latest_snapshot = snapshot
                self._latest_at = self._get_monotonic()
                self._publish(snapshot.model_dump_json())
                await asyncio.sleep(self._get_ws_interval())
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.error("MetricsBroadcaster loop error: %s", exc)
        finally:
            if container_refresh_task is not None and not container_refresh_task.done():
                container_refresh_task.cancel()
                try:
                    await container_refresh_task
                except (asyncio.CancelledError, Exception):
                    pass

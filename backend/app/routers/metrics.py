"""Metrics router — WebSocket stream, historical data, and alert configuration.

Endpoints:
    GET  /ws/metrics              WebSocket broadcasting live MetricsSnapshot
    GET  /api/metrics/history     Historical data with optional time-range and interval filters
    GET  /api/metrics/alerts      Current alert threshold configuration
    PUT  /api/metrics/alerts      Update alert thresholds and optional webhook URL
"""

import asyncio
import ipaddress
import json
import logging
import socket
import time
from datetime import datetime, timezone
from typing import Any
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.dependencies.auth import WS_PROTOCOL
from app.models.metrics_history import MetricsHistory
from app.models.setting import Setting
from app.services.alerts import ALERT_CONFIG_KEY, load_alert_config
from app.services.metrics_broadcaster import MetricsBroadcaster
from app.services.metrics_service import (
    metrics_service,
)

logger = logging.getLogger(__name__)

router = APIRouter(tags=["metrics"])
streams = APIRouter()

# Seconds between WebSocket metric pushes
WS_INTERVAL = settings.METRICS_WS_INTERVAL_SECONDS
CONTAINER_REFRESH_INTERVAL = settings.METRICS_CONTAINER_REFRESH_SECONDS

broadcaster = MetricsBroadcaster(
    get_service=lambda: metrics_service,
    get_ws_interval=lambda: WS_INTERVAL,
    get_container_interval=lambda: CONTAINER_REFRESH_INTERVAL,
    get_monotonic=lambda: time.monotonic(),
)

# ── WebSocket /ws/metrics ──────────────────────────────────────────────────────


@streams.websocket("/ws/metrics")
async def ws_metrics(websocket: WebSocket) -> None:
    """WebSocket endpoint that pushes live system metrics on each interval tick.

    Subscribers share one background ``MetricsBroadcaster`` so multiple tabs do
    not multiply Docker stats polling or corrupt ``psutil.cpu_percent()``.
    """
    await websocket.accept(subprotocol=WS_PROTOCOL)
    logger.info("WebSocket client connected: %s", websocket.client)

    queue = broadcaster.subscribe()
    try:
        while True:
            payload = await queue.get()
            await websocket.send_text(payload)
    except WebSocketDisconnect:
        logger.info("WebSocket client disconnected: %s", websocket.client)
    except Exception as e:
        logger.error("WebSocket error: %s", e)
        try:
            await websocket.close()
        except Exception:
            pass
    finally:
        await broadcaster.unsubscribe(queue)


# ── GET /api/metrics/history ───────────────────────────────────────────────────


def _naive_utc(value: datetime) -> datetime:
    """Normalize an (optionally offset-carrying) query param to naive UTC.

    ``metrics_history`` rows are stored as naive UTC; a param like
    ``2026-11-23T14:00:00+02:00`` must not be compared against them as-is.
    """
    return value.astimezone(timezone.utc).replace(tzinfo=None) if value.tzinfo else value


def _iso_utc_z(value: datetime) -> str:
    """Format a naive-UTC DB datetime as ISO 8601 with a ``Z`` suffix."""
    return value.replace(tzinfo=timezone.utc).isoformat().replace("+00:00", "Z")


@router.get("/api/metrics/history")
async def get_metrics_history(
    db: AsyncSession = Depends(get_db),
    from_ts: datetime | None = Query(None, alias="from", description="Start time (ISO 8601)"),
    to_ts: datetime | None = Query(None, alias="to", description="End time (ISO 8601)"),
    limit: int = Query(500, ge=1, le=2000, description="Maximum number of rows to return"),
) -> list[dict[str, Any]]:
    """Return the latest stored metrics history rows, optionally filtered by time range.

    Rows are sampled from the ``metrics_history`` table, which is populated
    every 60 seconds by the background scheduler. The newest ``limit`` rows
    (within the range) are selected first, then returned oldest-first.

    Args:
        db: Async database session.
        from_ts: Optional start of time range (may carry a UTC offset).
        to_ts: Optional end of time range (may carry a UTC offset).
        limit: Maximum rows to return (default 500, max 2000).

    Returns:
        List of metric snapshot dictionaries, ordered oldest-first, timestamps
        as ISO 8601 UTC with a ``Z`` suffix.

    Example response item::

        {
          "id": 42,
          "timestamp": "2024-11-15T03:00:00Z",
          "cpu_percent": 14.2,
          "ram_percent": 52.1,
          "ram_used_mb": 8421,
          "disk_percent": 55.0,
          "net_bytes_sent": 123456789,
          "net_bytes_recv": 987654321
        }
    """
    # Descending order + limit selects the *latest* N in the range;
    # id desc breaks ties for identical timestamps (same-second inserts).
    stmt = select(MetricsHistory).order_by(
        MetricsHistory.timestamp.desc(), MetricsHistory.id.desc()
    )

    if from_ts:
        stmt = stmt.where(MetricsHistory.timestamp >= _naive_utc(from_ts))
    if to_ts:
        stmt = stmt.where(MetricsHistory.timestamp <= _naive_utc(to_ts))

    stmt = stmt.limit(limit)

    result = await db.execute(stmt)
    rows = list(result.scalars().all())

    # Clients receive the selected newest rows oldest-first.
    rows.reverse()

    return [
        {
            "id": row.id,
            "timestamp": _iso_utc_z(row.timestamp),
            "cpu_percent": row.cpu_percent,
            "ram_percent": row.ram_percent,
            "ram_used_mb": row.ram_used_mb,
            "disk_percent": row.disk_percent,
            "net_bytes_sent": row.net_bytes_sent,
            "net_bytes_recv": row.net_bytes_recv,
        }
        for row in rows
    ]


# ── GET /api/metrics/alerts ────────────────────────────────────────────────────


@router.get("/api/metrics/alerts")
async def get_alert_config(db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    """Return the current alert threshold configuration.

    Returns:
        JSON with cpu_threshold, ram_threshold, disk_threshold (0–100) and webhook_url.

    Example response::

        {
          "cpu_threshold": 80,
          "ram_threshold": 85,
          "disk_threshold": 90,
          "webhook_url": "https://discord.com/api/webhooks/..."
        }
    """
    return await load_alert_config(db)


# ── PUT /api/metrics/alerts ────────────────────────────────────────────────────


class AlertConfigUpdatePayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    cpu_threshold: float | None = Field(default=None)
    ram_threshold: float | None = Field(default=None)
    disk_threshold: float | None = Field(default=None)
    webhook_url: str | None = Field(default=None, max_length=2048)


def _validate_webhook_url(raw_url: str) -> str:
    url = raw_url.strip()
    if not url:
        return ""
    parsed = urlparse(url)
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        raise HTTPException(
            status_code=400,
            detail="Webhook URL must be a valid http:// or https:// URL",
        )
    if settings.ALLOW_PRIVATE_WEBHOOKS:
        return url

    host = parsed.hostname.lower()
    if host in {"localhost", "host.docker.internal"} or host.endswith(
        (".local", ".internal", ".localhost")
    ):
        raise HTTPException(
            status_code=400,
            detail="Webhook URL cannot target local or internal hosts",
        )
    try:
        ip = ipaddress.ip_address(host)
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast:
            raise HTTPException(
                status_code=400,
                detail="Webhook URL cannot target private or loopback IP addresses",
            )
    except ValueError:
        # Hostname — optionally verify resolved IPs if DNS responds.
        try:
            infos = socket.getaddrinfo(host, parsed.port or (443 if parsed.scheme == "https" else 80))
            for info in infos:
                addr = info[4][0]
                if not isinstance(addr, str):
                    continue
                ip = ipaddress.ip_address(addr)
                if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved:
                    raise HTTPException(
                        status_code=400,
                        detail="Webhook URL resolves to a private or loopback IP address",
                    )
        except OSError:
            pass
    return url


@router.put("/api/metrics/alerts")
async def update_alert_config(
    config: AlertConfigUpdatePayload,
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Update alert threshold configuration with strict schema and SSRF validation."""
    current = await load_alert_config(db)
    updates = config.model_dump(exclude_none=True)
    current.update(updates)

    # Validate thresholds are in 0–100
    for key in ("cpu_threshold", "ram_threshold", "disk_threshold"):
        value = current.get(key)
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not 0 <= value <= 100:
            raise HTTPException(status_code=400, detail=f"{key} must be between 0 and 100")

    current["webhook_url"] = await asyncio.to_thread(
        _validate_webhook_url, str(current.get("webhook_url") or "")
    )

    serialized = json.dumps(current)

    # Upsert — update if row exists, insert otherwise
    result = await db.execute(select(Setting).where(Setting.key == ALERT_CONFIG_KEY))
    setting = result.scalar_one_or_none()

    if setting:
        setting.value = serialized
    else:
        db.add(Setting(key=ALERT_CONFIG_KEY, value=serialized))

    await db.commit()
    logger.info("Alert configuration updated")
    return current

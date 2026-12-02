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
from datetime import datetime, timedelta, timezone
from typing import Any, Literal
from urllib.parse import urlparse

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.dependencies.auth import WS_PROTOCOL, require_admin_user
from app.models.metrics_history import MetricsHistory
from app.models.setting import Setting
from app.models.user import User
from app.services.alerts import ALERT_CONFIG_KEY, load_alert_config
from app.services.audit_service import record_audit_event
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


_RANGE_DELTAS: dict[str, timedelta] = {
    "1h": timedelta(hours=1),
    "24h": timedelta(hours=24),
    "7d": timedelta(days=7),
}


def _downsample_history_rows(
    rows: list[MetricsHistory], max_points: int
) -> list[dict[str, Any]]:
    """Aggregate oldest-first rows into at most ``max_points`` peak buckets."""
    if not rows:
        return []
    if len(rows) <= max_points:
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

    bucket_size = len(rows) / max_points
    out: list[dict[str, Any]] = []
    for idx in range(max_points):
        start = int(idx * bucket_size)
        end = int((idx + 1) * bucket_size)
        chunk = rows[start:max(end, start + 1)]
        if not chunk:
            continue
        last = chunk[-1]
        out.append(
            {
                "id": last.id,
                "timestamp": _iso_utc_z(last.timestamp),
                "cpu_percent": max(r.cpu_percent for r in chunk),
                "ram_percent": max(r.ram_percent for r in chunk),
                "ram_used_mb": max(r.ram_used_mb for r in chunk),
                "disk_percent": max(r.disk_percent for r in chunk),
                "net_bytes_sent": last.net_bytes_sent,
                "net_bytes_recv": last.net_bytes_recv,
            }
        )
    return out


@router.get("/api/metrics/history")
async def get_metrics_history(
    db: AsyncSession = Depends(get_db),
    from_ts: datetime | None = Query(None, alias="from", description="Start time (ISO 8601)"),
    to_ts: datetime | None = Query(None, alias="to", description="End time (ISO 8601)"),
    range_window: Literal["1h", "24h", "7d"] | None = Query(
        None, alias="range", description="Convenience time range with server-side downsampling"
    ),
    max_points: int = Query(120, ge=30, le=500, description="Max points when range is set"),
    limit: int = Query(500, ge=1, le=2000, description="Maximum number of rows to return"),
) -> list[dict[str, Any]]:
    """Return stored metrics history rows, optionally downsampled for 24h / 7d windows."""
    if range_window is not None:
        cutoff = datetime.utcnow() - _RANGE_DELTAS[range_window]
        stmt = (
            select(MetricsHistory)
            .where(MetricsHistory.timestamp >= cutoff)
            .order_by(MetricsHistory.timestamp.asc(), MetricsHistory.id.asc())
        )
        result = await db.execute(stmt)
        rows = list(result.scalars().all())
        return _downsample_history_rows(rows, max_points)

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
    container_alerts_enabled: bool | None = Field(default=None)


class TestWebhookPayload(BaseModel):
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
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin_user),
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

    await record_audit_event(
        db,
        action="alerts.update",
        target=f"cpu={current['cpu_threshold']}% ram={current['ram_threshold']}% disk={current['disk_threshold']}%",
        user_id=current_user.id,
        request=request,
        success=True,
    )
    await db.commit()
    logger.info("Alert configuration updated")
    return current


@router.post("/api/metrics/alerts/test")
async def test_alert_webhook(
    payload: TestWebhookPayload | None = None,
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    """Send a test notification to the configured or supplied webhook URL."""
    stored = await load_alert_config(db)
    raw_url = (payload.webhook_url if payload and payload.webhook_url is not None else stored.get("webhook_url")) or ""
    url = await asyncio.to_thread(_validate_webhook_url, str(raw_url))
    if not url:
        raise HTTPException(status_code=400, detail="Webhook URL is required to send a test alert.")

    try:
        async with httpx.AsyncClient(timeout=5) as client:
            response = await client.post(
                url,
                json={"content": "**Homelab Dashboard — Test Alert**\nWebhook delivery is working."},
            )
            response.raise_for_status()
    except (httpx.HTTPError, httpx.InvalidURL) as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Webhook test failed: {exc}",
        ) from exc

    return {"status": "ok", "message": "Test webhook delivered successfully."}

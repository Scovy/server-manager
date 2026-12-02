"""Audit logging helper for recording and pruning security/ops events."""

from __future__ import annotations

import logging
from datetime import timedelta

from fastapi import Request
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.audit_log import AuditLog
from app.utils.time import utc_now_naive

logger = logging.getLogger(__name__)
AUDIT_RETENTION_DAYS = 90


def extract_client_ip(request: Request | None) -> str | None:
    if request is None:
        return None
    forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    if forwarded:
        return forwarded[:64]
    if request.client and request.client.host:
        return str(request.client.host)[:64]
    return None


async def record_audit_event(
    db: AsyncSession,
    *,
    action: str,
    target: str | None = None,
    user_id: int | None = None,
    request: Request | None = None,
    success: bool = True,
) -> None:
    """Append an audit log row inside the current DB session without failing callers."""
    try:
        db.add(
            AuditLog(
                user_id=user_id,
                action=action[:128],
                target=(target[:256] if target else None),
                ip_address=extract_client_ip(request),
                success=1 if success else 0,
            )
        )
        await db.flush()
    except Exception as exc:
        logger.warning("Failed to record audit event %s: %s", action, exc)


async def prune_old_audit_logs(db: AsyncSession, days: int = AUDIT_RETENTION_DAYS) -> int:
    cutoff = utc_now_naive() - timedelta(days=days)
    result = await db.execute(delete(AuditLog).where(AuditLog.timestamp < cutoff))
    return int(getattr(result, "rowcount", 0))

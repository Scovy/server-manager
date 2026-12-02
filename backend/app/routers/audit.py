"""Admin-only audit log query endpoint."""

from __future__ import annotations

from datetime import timezone
from typing import Any

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql.elements import ColumnElement

from app.database import get_db
from app.models.audit_log import AuditLog
from app.models.user import User

router = APIRouter(prefix="/api/audit", tags=["audit"])


@router.get("")
async def list_audit_events(
    db: AsyncSession = Depends(get_db),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    action: str | None = Query(None, max_length=128),
    success: bool | None = Query(None),
) -> dict[str, Any]:
    """Return paginated audit log events ordered newest-first."""
    filters: list[ColumnElement[bool]] = []
    if action and action.strip():
        filters.append(AuditLog.action.ilike(f"%{action.strip()}%"))
    if success is not None:
        filters.append(AuditLog.success == (1 if success else 0))

    count_stmt = select(func.count(AuditLog.id))
    for cond in filters:
        count_stmt = count_stmt.where(cond)
    total = int((await db.execute(count_stmt)).scalar_one())

    stmt = (
        select(AuditLog, User.username)
        .outerjoin(User, User.id == AuditLog.user_id)
        .order_by(AuditLog.timestamp.desc(), AuditLog.id.desc())
        .offset(offset)
        .limit(limit)
    )
    for cond in filters:
        stmt = stmt.where(cond)

    rows = (await db.execute(stmt)).all()
    items = []
    for log_row, username in rows:
        ts = log_row.timestamp
        iso_ts = (
            ts.replace(tzinfo=timezone.utc).isoformat().replace("+00:00", "Z")
            if ts is not None
            else ""
        )
        items.append(
            {
                "id": log_row.id,
                "timestamp": iso_ts,
                "user_id": log_row.user_id,
                "username": username or "system",
                "action": log_row.action,
                "target": log_row.target,
                "ip_address": log_row.ip_address,
                "success": bool(log_row.success),
            }
        )

    return {
        "total": total,
        "limit": limit,
        "offset": offset,
        "items": items,
    }

"""Backup router for config/full export, download, import, and archive management."""

from __future__ import annotations

import json
from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import Any, Literal, NoReturn

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from app.database import engine, get_db
from app.dependencies.auth import require_admin_user
from app.models.setting import Setting
from app.models.user import User
from app.services.audit_service import record_audit_event
from app.services.backup_service import BackupService
from app.services.maintenance import MaintenanceBusy, gate

router = APIRouter(prefix="/api/backup", tags=["backup"])

MAX_BACKUP_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024  # 2 GiB safety limit
BACKUP_SCHEDULE_KEY = "backup_schedule"
DEFAULT_BACKUP_SCHEDULE: dict[str, Any] = {
    "enabled": False,
    "mode": "config",
    "frequency": "daily",
    "day_of_week": "sun",
    "hour_utc": 3,
    "retention_count": 7,
    "last_run_at": None,
    "last_status": None,
}


class BackupSchedulePayload(BaseModel):
    enabled: bool = False
    mode: Literal["config", "full"] = "config"
    frequency: Literal["daily", "weekly"] = "daily"
    day_of_week: Literal["mon", "tue", "wed", "thu", "fri", "sat", "sun"] = "sun"
    hour_utc: int = Field(default=3, ge=0, le=23)
    retention_count: int = Field(default=7, ge=1, le=90)


async def load_backup_schedule(db: AsyncSession) -> dict[str, Any]:
    row = await db.execute(select(Setting).where(Setting.key == BACKUP_SCHEDULE_KEY))
    setting = row.scalar_one_or_none()
    if setting is None or not setting.value:
        return DEFAULT_BACKUP_SCHEDULE.copy()
    try:
        parsed = json.loads(str(setting.value))
        if isinstance(parsed, dict):
            return {**DEFAULT_BACKUP_SCHEDULE, **parsed}
    except (ValueError, TypeError):
        pass
    return DEFAULT_BACKUP_SCHEDULE.copy()


def _handle_service_error(exc: ValueError) -> NoReturn:
    message = str(exc)
    status = 404 if "not found" in message.lower() else 400
    raise HTTPException(status_code=status, detail=message)


@router.post("/export")
def export_backup(
    mode: str = Query("config", pattern="^(config|full)$"),
) -> FileResponse:
    service = BackupService()
    try:
        archive_path = service.create_backup(include_volumes=(mode == "full"))
        return FileResponse(
            path=archive_path,
            media_type="application/gzip",
            filename=archive_path.name,
        )
    except ValueError as exc:
        _handle_service_error(exc)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to create backup: {exc}") from exc


@router.get("/list")
def list_backups() -> list[dict[str, Any]]:
    service = BackupService()
    try:
        return service.list_backups()
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to list backups: {exc}") from exc


@router.get("/schedule")
async def get_backup_schedule(db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    return await load_backup_schedule(db)


@router.put("/schedule")
async def update_backup_schedule(
    payload: BackupSchedulePayload,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin_user),
) -> dict[str, Any]:
    current = await load_backup_schedule(db)
    updated = {
        **current,
        **payload.model_dump(),
    }
    serialized = json.dumps(updated)
    row = await db.execute(select(Setting).where(Setting.key == BACKUP_SCHEDULE_KEY))
    setting = row.scalar_one_or_none()
    if setting is None:
        db.add(Setting(key=BACKUP_SCHEDULE_KEY, value=serialized))
    else:
        setting.value = serialized
    await record_audit_event(
        db,
        action="backup.schedule_update",
        target=f"{updated['frequency']}@{updated['hour_utc']}h ({updated['mode']})",
        user_id=current_user.id,
        request=request,
        success=True,
    )
    await db.commit()
    return updated


@router.get("/{filename}")
def download_backup(filename: str) -> FileResponse:
    service = BackupService()
    try:
        archive_path = service.get_backup_path(filename)
        return FileResponse(
            path=archive_path,
            media_type="application/gzip",
            filename=archive_path.name,
        )
    except ValueError as exc:
        _handle_service_error(exc)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to download backup: {exc}") from exc


@router.delete("/{filename}")
def delete_backup(filename: str) -> dict[str, str]:
    service = BackupService()
    try:
        service.delete_backup(filename)
        return {"status": "ok", "message": "Backup removed"}
    except ValueError as exc:
        _handle_service_error(exc)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to delete backup: {exc}") from exc


@router.post("/import")
async def import_backup(request: Request, db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    temp_path: Path | None = None
    try:
        service = BackupService()
        # Buffer uploaded archive into persistent BACKUP_DIR BEFORE entering the
        # maintenance gate so slow client uploads never lock the panel in 503.
        raw_dir = service.backup_dir()
        staging_dir = raw_dir if isinstance(raw_dir, (str, Path)) else None
        total_bytes = 0
        with NamedTemporaryFile(
            prefix=".upload-backup-",
            suffix=".tar.gz",
            dir=staging_dir,
            delete=False,
        ) as f:
            temp_path = Path(f.name)
            async for chunk in request.stream():
                if not chunk:
                    continue
                total_bytes += len(chunk)
                if total_bytes > MAX_BACKUP_UPLOAD_BYTES:
                    raise HTTPException(
                        status_code=413,
                        detail="Backup archive exceeds maximum upload size (2 GiB)",
                    )
                await run_in_threadpool(f.write, chunk)
            if total_bytes == 0:
                raise HTTPException(status_code=400, detail="Backup payload is empty")

        with gate.restore():
            await db.commit()  # release the authentication query before touching SQLite
            await engine.dispose()
            try:
                return await run_in_threadpool(service.restore_backup, temp_path)
            finally:
                await engine.dispose()
    except MaintenanceBusy as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except HTTPException:
        raise
    except ValueError as exc:
        _handle_service_error(exc)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to restore backup: {exc}") from exc
    finally:
        if temp_path:
            temp_path.unlink(missing_ok=True)

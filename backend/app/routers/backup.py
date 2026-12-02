"""Backup router for config/full export, download, import, and archive management."""

from __future__ import annotations

from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import Any, NoReturn

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import FileResponse
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from app.database import engine, get_db
from app.services.backup_service import BackupService
from app.services.maintenance import MaintenanceBusy, gate

router = APIRouter(prefix="/api/backup", tags=["backup"])

MAX_BACKUP_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024  # 2 GiB safety limit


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

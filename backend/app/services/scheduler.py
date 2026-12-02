"""APScheduler background jobs for periodic metrics recording and cleanup.

Two jobs run on the AsyncIOScheduler:
1. **Record metrics** (every 60 s) — takes a MetricsSnapshot and inserts a row
   into the ``metrics_history`` table.
2. **Prune old records** (every 60 s, offset by 30 s) — deletes rows older than
   7 days to keep the SQLite file from growing unboundedly.

Usage::

    from app.services.scheduler import start_scheduler, stop_scheduler

    # In FastAPI lifespan:
    scheduler = start_scheduler(async_session_factory)
    ...
    stop_scheduler(scheduler)
"""

import asyncio
import json
import logging
from datetime import datetime, timedelta, timezone

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.models.metrics_history import MetricsHistory
from app.models.setting import Setting
from app.routers.backup import BACKUP_SCHEDULE_KEY, load_backup_schedule
from app.services.alerts import ThresholdAlerts, load_alert_config
from app.services.audit_service import prune_old_audit_logs
from app.services.backup_service import BackupService
from app.services.maintenance import MaintenanceBusy, gate
from app.services.marketplace_service import get_all_container_statuses
from app.services.metrics_service import metrics_service

logger = logging.getLogger(__name__)

# How long to keep history rows before pruning
HISTORY_TTL_DAYS = 7
_WEEKDAYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")


async def _record_metrics(
    session_factory: async_sessionmaker[AsyncSession], alerts: ThresholdAlerts
) -> None:
    """Take a snapshot and persist it to the database.

    This function is called by APScheduler every 60 seconds.
    Errors are caught and logged so a transient failure doesn't crash the job.

    Args:
        session_factory: Factory for creating async DB sessions.
    """
    try:
        with gate.operation():
            snapshot = await metrics_service.get_snapshot(include_containers=False)
            row = MetricsHistory(
                timestamp=datetime.utcnow(),
                cpu_percent=snapshot.cpu_percent,
                ram_percent=snapshot.ram_percent,
                ram_used_mb=snapshot.ram_used_mb,
                disk_percent=snapshot.disk_percent,
                net_bytes_sent=snapshot.net_bytes_sent,
                net_bytes_recv=snapshot.net_bytes_recv,
            )
            async with session_factory() as session:
                config = await load_alert_config(session)
                session.add(row)
                await session.commit()
        # Deliver outbound webhooks outside the maintenance gate so a slow
        # webhook cannot block backup restores with 409 MaintenanceBusy.
        await alerts.evaluate(snapshot, config)
        if config.get("container_alerts_enabled") and config.get("webhook_url"):
            statuses = await asyncio.to_thread(get_all_container_statuses)
            await alerts.evaluate_containers(statuses, config)
        logger.debug(
            "Metrics snapshot saved: cpu=%.1f%% ram=%.1f%%",
            snapshot.cpu_percent,
            snapshot.ram_percent,
        )
    except MaintenanceBusy:
        return
    except Exception as e:
        logger.error("Failed to record metrics snapshot: %s", e)


async def _prune_old_metrics(session_factory: async_sessionmaker[AsyncSession]) -> None:
    """Delete metrics history rows older than HISTORY_TTL_DAYS.

    This function is called by APScheduler every 60 seconds (offset 30 s
    from the record job to avoid contention).

    Args:
        session_factory: Factory for creating async DB sessions.
    """
    try:
        with gate.operation():
            cutoff = datetime.utcnow() - timedelta(days=HISTORY_TTL_DAYS)
            async with session_factory() as session:
                result = await session.execute(
                    delete(MetricsHistory).where(MetricsHistory.timestamp < cutoff)
                )
                await prune_old_audit_logs(session)
                await session.commit()
                deleted = int(getattr(result, "rowcount", 0))
            if deleted:
                logger.info(
                    "Pruned %d old metrics rows (older than %d days)",
                    deleted,
                    HISTORY_TTL_DAYS,
                )
    except MaintenanceBusy:
        return
    except Exception as e:
        logger.error("Failed to prune metrics history: %s", e)


async def _check_scheduled_backup(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Run an automatic scheduled backup when the configured UTC window is reached."""
    try:
        async with session_factory() as session:
            schedule = await load_backup_schedule(session)
        if not schedule.get("enabled"):
            return

        now = datetime.now(timezone.utc)
        target_hour = int(schedule.get("hour_utc", 3))
        if now.hour != target_hour:
            return
        if schedule.get("frequency") == "weekly":
            target_day = str(schedule.get("day_of_week", "sun")).lower()
            if _WEEKDAYS[now.weekday()] != target_day:
                return

        last_run_raw = schedule.get("last_run_at")
        if isinstance(last_run_raw, str) and last_run_raw:
            try:
                last_dt = datetime.fromisoformat(last_run_raw.replace("Z", "+00:00"))
                if last_dt.date() == now.date() and last_dt.hour == now.hour:
                    return
            except ValueError:
                pass

        include_volumes = schedule.get("mode") == "full"
        retention = int(schedule.get("retention_count", 7))
        status_note = "ok"
        try:
            with gate.operation():
                service = BackupService()
                archive = await asyncio.to_thread(
                    service.create_backup, include_volumes, prefix="auto-"
                )
                pruned = await asyncio.to_thread(service.prune_scheduled_backups, retention)
                status_note = f"ok ({archive.name}, pruned {pruned})"
        except MaintenanceBusy:
            return
        except Exception as exc:
            status_note = f"error: {exc}"
            logger.error("Scheduled backup failed: %s", exc)

        schedule["last_run_at"] = now.isoformat().replace("+00:00", "Z")
        schedule["last_status"] = status_note
        serialized = json.dumps(schedule)
        async with session_factory() as session:
            row = await session.execute(select(Setting).where(Setting.key == BACKUP_SCHEDULE_KEY))
            setting = row.scalar_one_or_none()
            if setting is None:
                session.add(Setting(key=BACKUP_SCHEDULE_KEY, value=serialized))
            else:
                setting.value = serialized
            await session.commit()
    except Exception as exc:
        logger.error("Scheduled backup check error: %s", exc)


def start_scheduler(session_factory: async_sessionmaker[AsyncSession]) -> AsyncIOScheduler:
    """Create, configure and start the APScheduler instance.

    Args:
        session_factory: SQLAlchemy async session factory to inject into jobs.

    Returns:
        The running AsyncIOScheduler instance (store a reference to call stop_scheduler).
    """
    scheduler = AsyncIOScheduler()

    scheduler.add_job(
        _record_metrics,
        trigger="interval",
        seconds=60,
        id="record_metrics",
        kwargs={"session_factory": session_factory, "alerts": ThresholdAlerts()},
        replace_existing=True,
    )
    scheduler.add_job(
        _prune_old_metrics,
        trigger="interval",
        seconds=60,
        id="prune_metrics",
        kwargs={"session_factory": session_factory},
        replace_existing=True,
        # Offset by 30 s so record and prune don't run at the same instant
        next_run_time=datetime.now() + timedelta(seconds=30),
    )
    scheduler.add_job(
        _check_scheduled_backup,
        trigger="interval",
        minutes=15,
        id="scheduled_backup",
        kwargs={"session_factory": session_factory},
        replace_existing=True,
    )

    scheduler.start()
    logger.info("Background scheduler started (record + prune jobs active)")
    return scheduler


def stop_scheduler(scheduler: AsyncIOScheduler) -> None:
    """Gracefully shut down the scheduler.

    Args:
        scheduler: The scheduler instance returned by start_scheduler.
    """
    scheduler.shutdown(wait=False)
    logger.info("Background scheduler stopped")

"""Shared CRUD helpers for the key-value ``settings`` table."""

from __future__ import annotations

import json
from collections.abc import Iterable
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.setting import Setting
from app.services.domain_utils import normalize_base_domain

TRUTHY_VALUES = frozenset({"1", "true", "yes", "on"})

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


def parse_bool_setting(value: str | None, default: bool = False) -> bool:
    if value is None:
        return default
    return value.strip().lower() in TRUTHY_VALUES


async def get_setting(db: AsyncSession, key: str) -> str | None:
    row = await db.execute(select(Setting).where(Setting.key == key))
    setting = row.scalar_one_or_none()
    if setting is None or setting.value is None:
        return None
    return str(setting.value)


async def get_settings_map(db: AsyncSession, keys: Iterable[str]) -> dict[str, str]:
    key_tuple = tuple(keys)
    if not key_tuple:
        return {}
    rows = await db.execute(select(Setting.key, Setting.value).where(Setting.key.in_(key_tuple)))
    return {str(k): str(v) for k, v in rows.all() if v is not None}


async def set_setting(db: AsyncSession, key: str, value: str) -> None:
    row = await db.execute(select(Setting).where(Setting.key == key))
    setting = row.scalar_one_or_none()
    if setting is None:
        db.add(Setting(key=key, value=value))
    else:
        setting.value = value


async def delete_setting(db: AsyncSession, key: str) -> None:
    row = await db.execute(select(Setting).where(Setting.key == key))
    setting = row.scalar_one_or_none()
    if setting is not None:
        await db.delete(setting)


async def get_json_setting(
    db: AsyncSession, key: str, default: dict[str, Any]
) -> dict[str, Any]:
    raw = await get_setting(db, key)
    if not raw:
        return default.copy()
    try:
        parsed = json.loads(raw)
        if isinstance(parsed, dict):
            return {**default, **parsed}
    except (json.JSONDecodeError, ValueError, TypeError):
        pass
    return default.copy()


async def set_json_setting(db: AsyncSession, key: str, payload: dict[str, Any]) -> None:
    await set_setting(db, key, json.dumps(payload))


async def load_domain_settings(db: AsyncSession) -> tuple[str | None, bool]:
    """Return ``(normalized_base_domain, https_enabled)`` from setup settings."""
    values = await get_settings_map(db, ("setup_domain", "setup_https_enabled"))
    base_domain = normalize_base_domain(values.get("setup_domain"))
    https_enabled = parse_bool_setting(values.get("setup_https_enabled"), default=True)
    return base_domain, https_enabled


async def load_backup_schedule(db: AsyncSession) -> dict[str, Any]:
    """Load scheduled backup configuration merged with defaults."""
    return await get_json_setting(db, BACKUP_SCHEDULE_KEY, DEFAULT_BACKUP_SCHEDULE)


async def save_backup_schedule(db: AsyncSession, config: dict[str, Any]) -> None:
    """Persist scheduled backup configuration as JSON."""
    await set_json_setting(db, BACKUP_SCHEDULE_KEY, config)

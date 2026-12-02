"""UTC timestamp utilities for SQLite-stored naive UTC datetimes."""

from __future__ import annotations

from datetime import datetime, timezone


def utc_now_naive() -> datetime:
    """Return current UTC time as a naive datetime (compatible with SQLite DateTime)."""
    return datetime.now(timezone.utc).replace(tzinfo=None)

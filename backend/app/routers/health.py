"""Health check endpoint for monitoring service status."""

import asyncio
from typing import Any

import docker
from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db

router = APIRouter(prefix="/api", tags=["system"])


def _ping_docker() -> None:
    client = docker.from_env()
    try:
        client.ping()
    finally:
        client.close()


@router.get("/health")
async def health_check(db: AsyncSession = Depends(get_db)) -> dict[str, Any]:
    """Return the health status of all system components."""
    components: dict[str, str] = {"backend": "ok"}

    # Check database connectivity
    try:
        await db.execute(text("SELECT 1"))
        components["database"] = "ok"
    except Exception as e:
        components["database"] = f"error: {e}"

    # Check Docker Engine connectivity without blocking the asyncio event loop
    try:
        await asyncio.to_thread(_ping_docker)
        components["docker"] = "ok"
    except Exception as e:
        components["docker"] = f"error: {e}"

    # Overall status is "degraded" if any component is not OK
    overall = "ok" if all(v == "ok" for v in components.values()) else "degraded"

    return {
        "status": overall,
        "version": settings.VERSION,
        "components": components,
    }

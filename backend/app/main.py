"""FastAPI application entrypoint.

This module creates the FastAPI app instance, configures middleware,
and includes all routers. Database migrations run automatically on startup,
and the background metrics scheduler is started during lifespan.
"""

import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from fastapi import APIRouter, Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.database import async_session
from app.dependencies.auth import require_admin_user, require_websocket_admin
from app.routers import (
    audit,
    auth,
    backup,
    containers,
    docker_resources,
    domains,
    health,
    marketplace,
    metrics,
    setup,
    users,
)
from app.services.docker_client import docker_client_manager
from app.services.maintenance import MaintenanceMiddleware
from app.services.scheduler import start_scheduler, stop_scheduler

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """Application lifespan handler."""
    # Start background metrics scheduler and pre-warm container summary in background.
    scheduler: AsyncIOScheduler = start_scheduler(async_session)
    warmup_task = asyncio.create_task(metrics.broadcaster.warm_up())

    yield  # Application runs here

    # Graceful shutdown
    if not warmup_task.done():
        warmup_task.cancel()
        try:
            await warmup_task
        except asyncio.CancelledError:
            pass
    await metrics.broadcaster.shutdown()
    stop_scheduler(scheduler)
    docker_client_manager.reset()
    logger.info("Shutting down Homelab Dashboard...")


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.VERSION,
    description=(
        "Web-based management panel for homelab servers. "
        "Provides system monitoring, Docker container management, "
        "app marketplace, and automated SSL with reverse proxy."
    ),
    docs_url="/api/docs",
    redoc_url="/api/redoc",
    openapi_url="/api/openapi.json",
    lifespan=lifespan,
)

# Register MaintenanceMiddleware BEFORE CORSMiddleware so CORS is outermost and
# attaches Access-Control-Allow-* headers even to 503 Maintenance responses.
app.add_middleware(MaintenanceMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Configure logging without flooding Docker logs with low-level driver spam.
logging.basicConfig(
    level=logging.DEBUG if settings.DEBUG else logging.INFO,
    format="%(asctime)s | %(levelname)-8s | %(name)s | %(message)s",
)
for noisy_logger in (
    "aiosqlite",
    "urllib3",
    "httpcore",
    "httpx",
    "sqlalchemy.engine",
    "apscheduler.executors.default",
    "docker.utils.config",
    "docker.auth",
    "tzlocal",
):
    logging.getLogger(noisy_logger).setLevel(logging.WARNING)

# Include routers
app.include_router(health.router)
app.include_router(auth.router)
app.include_router(setup.router)

management = APIRouter(dependencies=[Depends(require_admin_user)])
management.include_router(backup.router)
management.include_router(metrics.router)
management.include_router(containers.router)
management.include_router(docker_resources.router)
management.include_router(marketplace.router)
management.include_router(domains.router)
management.include_router(users.router)
management.include_router(audit.router)
app.include_router(management)

streams = APIRouter(dependencies=[Depends(require_websocket_admin)])
streams.include_router(metrics.streams)
streams.include_router(containers.streams)
app.include_router(streams)

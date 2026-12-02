"""Shared HTTP error mapping and Docker service context helpers for routers."""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any, Callable, NoReturn, TypeVar

from docker.errors import DockerException
from fastapi import HTTPException

TService = TypeVar("TService")


def raise_service_http_error(exc: ValueError) -> NoReturn:
    """Convert a domain/service ValueError into a 404 or 400 HTTPException."""
    message = str(exc)
    status_code = 404 if "not found" in message.lower() else 400
    raise HTTPException(status_code=status_code, detail=message) from exc


@contextmanager
def open_docker_service(
    service_factory: Callable[..., TService],
    *,
    connect_docker: bool = True,
    unavailable_prefix: str = "Docker unavailable",
    catch_all_as_unavailable: bool = False,
) -> Iterator[TService]:
    """Open a Docker-backed service, map standard exceptions to HTTP errors, and close cleanly."""
    try:
        service: Any = (
            service_factory()
            if connect_docker
            else service_factory(connect_docker=False)
        )
    except DockerException as exc:
        raise HTTPException(status_code=503, detail=f"{unavailable_prefix}: {exc}") from exc

    try:
        yield service
    except HTTPException:
        raise
    except ValueError as exc:
        raise_service_http_error(exc)
    except DockerException as exc:
        raise HTTPException(status_code=503, detail=f"{unavailable_prefix}: {exc}") from exc
    except Exception as exc:
        if catch_all_as_unavailable:
            raise HTTPException(status_code=503, detail=f"{unavailable_prefix}: {exc}") from exc
        raise
    finally:
        service.close()

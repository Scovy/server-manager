"""Container management router (Phase 3).

Provides lifecycle actions, stats, logs, exec terminal, and compose/env endpoints.
"""

from __future__ import annotations

import asyncio
import io
import json
import socket as stdlib_socket
import threading
from collections.abc import AsyncIterator
from typing import Any, NoReturn

from docker.errors import DockerException
from fastapi import APIRouter, Depends, HTTPException, Query, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.dependencies.auth import WS_PROTOCOL
from app.models.app import App
from app.models.setting import Setting
from app.services.docker_service import DockerService, parse_env_payload
from app.services.marketplace_service import (
    _cleanup_compose_network,
    normalize_base_domain,
    sync_caddy_marketplace_routes,
)

router = APIRouter(prefix="/api/containers", tags=["containers"])
streams = APIRouter(prefix="/api/containers")


class ComposeUpdatePayload(BaseModel):
    content: str = Field(..., min_length=1)


def _handle_service_error(exc: ValueError) -> NoReturn:
    message = str(exc)
    status = 404 if "not found" in message.lower() else 400
    raise HTTPException(status_code=status, detail=message)


def _open_docker_service() -> DockerService:
    try:
        return DockerService()
    except DockerException as exc:
        raise HTTPException(status_code=503, detail=f"Docker unavailable: {exc}") from exc


@router.get("")
def list_containers(
    all: bool = Query(True, description="Include stopped containers"),
) -> list[dict[str, Any]]:
    service = _open_docker_service()
    try:
        return service.list_containers(all_containers=all)
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"Docker unavailable: {exc}") from exc
    finally:
        service.close()


@router.get("/{container_id}")
def get_container(container_id: str) -> dict[str, Any]:
    service = _open_docker_service()
    try:
        return service.get_container(container_id)
    except ValueError as exc:
        _handle_service_error(exc)
    except DockerException as exc:
        raise HTTPException(status_code=503, detail=f"Docker unavailable: {exc}") from exc
    finally:
        service.close()


@router.post("/{container_id}/start")
def start_container(container_id: str) -> dict[str, str]:
    service = _open_docker_service()
    try:
        service.start(container_id)
        return {"status": "ok", "message": "Container started"}
    except ValueError as exc:
        _handle_service_error(exc)
    except DockerException as exc:
        raise HTTPException(status_code=503, detail=f"Docker unavailable: {exc}") from exc
    finally:
        service.close()


@router.post("/{container_id}/stop")
def stop_container(container_id: str) -> dict[str, str]:
    service = _open_docker_service()
    try:
        service.stop(container_id)
        return {"status": "ok", "message": "Container stopped"}
    except ValueError as exc:
        _handle_service_error(exc)
    except DockerException as exc:
        raise HTTPException(status_code=503, detail=f"Docker unavailable: {exc}") from exc
    finally:
        service.close()


@router.post("/{container_id}/restart")
def restart_container(container_id: str) -> dict[str, str]:
    service = _open_docker_service()
    try:
        service.restart(container_id)
        return {"status": "ok", "message": "Container restarted"}
    except ValueError as exc:
        _handle_service_error(exc)
    except DockerException as exc:
        raise HTTPException(status_code=503, detail=f"Docker unavailable: {exc}") from exc
    finally:
        service.close()


@router.post("/{container_id}/kill")
def kill_container(container_id: str) -> dict[str, str]:
    service = _open_docker_service()
    try:
        service.kill(container_id)
        return {"status": "ok", "message": "Container killed"}
    except ValueError as exc:
        _handle_service_error(exc)
    except DockerException as exc:
        raise HTTPException(status_code=503, detail=f"Docker unavailable: {exc}") from exc
    finally:
        service.close()


@router.delete("/{container_id}")
async def remove_container(
    container_id: str,
    volumes: bool = Query(False, description="Remove attached anonymous volumes"),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    def _inspect_and_remove() -> tuple[str | None, str | None]:
        service = _open_docker_service()
        container_name: str | None = None
        compose_project: str | None = None
        try:
            try:
                details = service.get_container(container_id)
                container_name = str(details.get("name") or "") or None
                labels = details.get("labels") or {}
                if labels.get("com.homelab.managed") == "true":
                    compose_project = str(
                        labels.get("com.docker.compose.project")
                        or (
                            f"homelab-{labels['com.homelab.installation']}"
                            if labels.get("com.homelab.installation")
                            else ""
                        )
                    ) or None
            except ValueError:
                pass

            service.remove(container_id, remove_volumes=volumes)
            if compose_project and service.client is not None:
                _cleanup_compose_network(service.client, compose_project)
            return container_name, compose_project
        finally:
            service.close()

    try:
        removed_name, _ = await asyncio.to_thread(_inspect_and_remove)
    except ValueError as exc:
        _handle_service_error(exc)
    except DockerException as exc:
        raise HTTPException(status_code=503, detail=f"Docker unavailable: {exc}") from exc

    # If the deleted container belonged to a Marketplace app, remove its DB record
    # and re-sync Caddy so no orphaned subdomain route remains returning 502.
    if removed_name:
        app_row = await db.execute(
            select(App).where(
                (App.container_name == removed_name) | (App.app_name == removed_name)
            )
        )
        matched_app = app_row.scalar_one_or_none()
        if matched_app is not None:
            await db.delete(matched_app)
            await db.flush()
            setting_rows = await db.execute(
                select(Setting.key, Setting.value).where(
                    Setting.key.in_(("setup_domain", "setup_https_enabled"))
                )
            )
            values = {k: v for k, v in setting_rows.all() if v is not None}
            base_domain = normalize_base_domain(values.get("setup_domain"))
            raw_https = values.get("setup_https_enabled")
            https_enabled = (
                True
                if raw_https is None
                else raw_https.strip().lower() in {"1", "true", "yes", "on"}
            )
            remaining = await db.execute(select(App.app_name, App.host_port))
            routes = [(name, port) for name, port in remaining.all()]
            await asyncio.to_thread(
                sync_caddy_marketplace_routes,
                routes,
                base_domain,
                https_enabled=https_enabled,
            )

    return {"status": "ok", "message": "Container removed"}


@router.get("/{container_id}/stats")
def get_container_stats(container_id: str) -> dict[str, Any]:
    service = _open_docker_service()
    try:
        return service.get_stats(container_id)
    except ValueError as exc:
        _handle_service_error(exc)
    except DockerException as exc:
        raise HTTPException(status_code=503, detail=f"Docker unavailable: {exc}") from exc
    finally:
        service.close()


@router.get("/{container_id}/logs")
async def stream_logs(
    request: Request,
    container_id: str,
    tail: int = Query(200, ge=1, le=2000),
) -> StreamingResponse:
    """SSE log stream using Docker's native follow mode with clean disconnect teardown."""

    async def event_stream() -> AsyncIterator[str]:
        loop = asyncio.get_running_loop()
        queue: asyncio.Queue[str | None] = asyncio.Queue(maxsize=256)
        stop_event = threading.Event()
        raw_stream_holder: list[Any] = []
        service_holder: list[DockerService] = []

        def _put_drop_oldest(item: str | None) -> None:
            if stop_event.is_set() and item is not None:
                return
            if queue.full():
                try:
                    queue.get_nowait()
                except asyncio.QueueEmpty:
                    pass
            try:
                queue.put_nowait(item)
            except asyncio.QueueFull:
                pass

        def _enqueue(item: str | None) -> None:
            if stop_event.is_set() and item is not None:
                return
            try:
                loop.call_soon_threadsafe(_put_drop_oldest, item)
            except Exception:
                pass

        def _reader() -> None:
            try:
                service = DockerService()
                service_holder.append(service)
            except Exception as exc:
                _enqueue(f"data: {json.dumps({'logs': '', 'error': f'Docker unavailable: {exc}'})}\n\n")
                _enqueue(None)
                return

            try:
                iterator = service.stream_logs_follow(container_id, tail)
                raw_stream_holder.append(iterator)
                for chunk in iterator:
                    if stop_event.is_set():
                        break
                    text = (
                        chunk.decode("utf-8", errors="replace")
                        if isinstance(chunk, (bytes, bytearray))
                        else str(chunk)
                    )
                    _enqueue(f"data: {json.dumps({'logs': text})}\n\n")
            except ValueError as exc:
                if not stop_event.is_set():
                    _enqueue(f"data: {json.dumps({'logs': '', 'error': str(exc)})}\n\n")
            except Exception as exc:
                if not stop_event.is_set():
                    _enqueue(
                        f"data: {json.dumps({'logs': '', 'error': f'Docker unavailable: {exc}'})}\n\n"
                    )
            finally:
                try:
                    service.close()
                except Exception:
                    pass
                _enqueue(None)

        thread = threading.Thread(target=_reader, daemon=True)
        thread.start()

        try:
            while True:
                if await request.is_disconnected():
                    break
                try:
                    item = await asyncio.wait_for(queue.get(), timeout=1.0)
                except asyncio.TimeoutError:
                    continue
                if item is None:
                    break
                yield item
        finally:
            stop_event.set()
            for iterator in raw_stream_holder:
                close_fn = getattr(iterator, "close", None)
                if callable(close_fn):
                    try:
                        close_fn()
                    except Exception:
                        pass
            for service in service_holder:
                try:
                    service.close()
                except Exception:
                    pass

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.get("/{container_id}/compose")
def get_compose(container_id: str) -> dict[str, str]:
    service = _open_docker_service()
    try:
        path, content = service.get_compose(container_id)
        return {"path": path, "content": content}
    except ValueError as exc:
        _handle_service_error(exc)
    except DockerException as exc:
        raise HTTPException(status_code=503, detail=f"Docker unavailable: {exc}") from exc
    finally:
        service.close()


@router.put("/{container_id}/compose")
def update_compose(container_id: str, payload: ComposeUpdatePayload) -> dict[str, str]:
    service = _open_docker_service()
    try:
        path = service.update_compose(container_id, payload.content)
        return {"status": "ok", "path": path}
    except ValueError as exc:
        _handle_service_error(exc)
    except DockerException as exc:
        raise HTTPException(status_code=503, detail=f"Docker unavailable: {exc}") from exc
    finally:
        service.close()


@router.post("/{container_id}/apply")
def apply_compose_changes(container_id: str) -> dict[str, str]:
    """Apply compose/env edits by recreating compose services."""
    service = _open_docker_service()
    try:
        return service.apply_compose(container_id)
    except ValueError as exc:
        _handle_service_error(exc)
    except DockerException as exc:
        raise HTTPException(status_code=503, detail=f"Docker unavailable: {exc}") from exc
    finally:
        service.close()


@router.post("/{container_id}/update")
def update_compose_stack(container_id: str) -> dict[str, str]:
    """Pull latest container images and recreate compose services."""
    service = _open_docker_service()
    try:
        return service.update_compose_stack(container_id)
    except ValueError as exc:
        _handle_service_error(exc)
    except DockerException as exc:
        raise HTTPException(status_code=503, detail=f"Docker unavailable: {exc}") from exc
    finally:
        service.close()


@router.get("/{container_id}/env")
def get_env(
    container_id: str,
    format: str = Query("map", pattern="^(map|text)$"),
) -> dict[str, Any]:
    service = _open_docker_service()
    try:
        if format == "text":
            return {"content": service.get_env_file(container_id)}
        return {"env": service.get_env(container_id)}
    except ValueError as exc:
        _handle_service_error(exc)
    except DockerException as exc:
        raise HTTPException(status_code=503, detail=f"Docker unavailable: {exc}") from exc
    finally:
        service.close()


@router.put("/{container_id}/env")
def update_env(container_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    service = _open_docker_service()
    try:
        env_data = payload.get("env")
        if isinstance(env_data, str):
            env_data = parse_env_payload(env_data)
        if not isinstance(env_data, dict):
            raise HTTPException(status_code=400, detail="Payload must include env map or text")
        updated = service.update_env(container_id, {str(k): str(v) for k, v in env_data.items()})
        return {"status": "ok", "env": updated}
    except ValueError as exc:
        _handle_service_error(exc)
    except DockerException as exc:
        raise HTTPException(status_code=503, detail=f"Docker unavailable: {exc}") from exc
    finally:
        service.close()


def _shutdown_exec_socket(sock: Any) -> None:
    """Shutdown and close a Docker exec socket to unblock any pending recv()."""
    for obj in (getattr(sock, "_sock", None), sock):
        if obj is None:
            continue
        shutdown_fn = getattr(obj, "shutdown", None)
        if callable(shutdown_fn):
            try:
                shutdown_fn(stdlib_socket.SHUT_RDWR)
            except OSError:
                pass
        close_fn = getattr(obj, "close", None)
        if callable(close_fn):
            try:
                close_fn()
            except OSError:
                pass


@streams.websocket("/{container_id}/exec")
async def ws_exec_container(
    websocket: WebSocket,
    container_id: str,
    cmd: str = Query("/bin/sh"),
) -> None:
    """Interactive WebSocket terminal attached to a container exec session."""
    await websocket.accept(subprotocol=WS_PROTOCOL)
    try:
        service = DockerService()
    except Exception as exc:
        await websocket.send_text(f"ERROR: Docker unavailable: {exc}")
        await websocket.close(code=1011)
        return

    exec_id: str | None = None
    try:
        exec_cmd = await asyncio.to_thread(service.resolve_exec_command, container_id, cmd)
        session_opener = getattr(service, "open_exec_session_with_command", None)
        if callable(session_opener):
            opened = await asyncio.to_thread(session_opener, container_id, exec_cmd)
            if isinstance(opened, tuple) and len(opened) == 2:
                exec_id, sock = opened
            else:
                sock = opened
        else:
            sock = await asyncio.to_thread(
                service.open_exec_socket_with_command,
                container_id,
                exec_cmd,
            )
    except ValueError as exc:
        await websocket.send_text(f"ERROR: {exc}")
        await websocket.close(code=1011)
        service.close()
        return
    except Exception as exc:
        await websocket.send_text(f"ERROR: Docker unavailable: {exc}")
        await websocket.close(code=1011)
        service.close()
        return

    # Set a short socket timeout so blocked recv() threads exit promptly on cancel.
    for obj in (getattr(sock, "_sock", None), sock):
        settimeout = getattr(obj, "settimeout", None)
        if callable(settimeout):
            try:
                settimeout(0.5)
            except OSError:
                pass

    stop_event = threading.Event()

    def _read_chunk(max_bytes: int) -> bytes:
        objects = [sock]
        raw_socket = getattr(sock, "_sock", None)
        if raw_socket is not None:
            objects.append(raw_socket)

        for obj in objects:
            receiver = getattr(obj, "recv", None)
            if callable(receiver):
                while not stop_event.is_set():
                    try:
                        data = receiver(max_bytes)
                        if isinstance(data, str):
                            return data.encode("utf-8", errors="replace")
                        return b"" if data is None else bytes(data)
                    except (TimeoutError, stdlib_socket.timeout):
                        continue
                    except OSError:
                        return b""
                return b""

            reader = getattr(obj, "read", None)
            if callable(reader):
                try:
                    data = reader(max_bytes)
                except (OSError, io.UnsupportedOperation):
                    continue
                if isinstance(data, str):
                    return data.encode("utf-8", errors="replace")
                return b"" if data is None else bytes(data)

        raise RuntimeError("Docker exec socket does not support read/recv")

    async def socket_write(data: bytes) -> None:
        objects = [sock]
        raw_socket = getattr(sock, "_sock", None)
        if raw_socket is not None:
            objects.append(raw_socket)

        for obj in objects:
            sender_all = getattr(obj, "sendall", None)
            if callable(sender_all):
                try:
                    await asyncio.to_thread(sender_all, data)
                    return
                except (OSError, io.UnsupportedOperation):
                    pass

            sender = getattr(obj, "send", None)
            if callable(sender):
                try:
                    await asyncio.to_thread(sender, data)
                    return
                except (OSError, io.UnsupportedOperation):
                    pass

            writer = getattr(obj, "write", None)
            if callable(writer):
                try:
                    await asyncio.to_thread(writer, data)
                except (OSError, io.UnsupportedOperation):
                    continue
                flusher = getattr(obj, "flush", None)
                if callable(flusher):
                    try:
                        await asyncio.to_thread(flusher)
                    except (OSError, io.UnsupportedOperation):
                        pass
                return

        raise RuntimeError("Docker exec socket does not support write/send")

    async def pipe_container_output() -> None:
        while not stop_event.is_set():
            chunk = await asyncio.to_thread(_read_chunk, 4096)
            if not chunk:
                break
            text = chunk.decode("utf-8", errors="replace")
            await websocket.send_text(text)

    async def pipe_client_input() -> None:
        while not stop_event.is_set():
            data = await websocket.receive_text()
            if data.startswith("{") and exec_id:
                try:
                    msg = json.loads(data)
                    if (
                        isinstance(msg, dict)
                        and msg.get("type") == "resize"
                        and isinstance(msg.get("cols"), int)
                        and isinstance(msg.get("rows"), int)
                    ):
                        await asyncio.to_thread(
                            service.resize_exec,
                            exec_id,
                            msg["cols"],
                            msg["rows"],
                        )
                        continue
                except (ValueError, TypeError):
                    pass
            await socket_write(data.encode("utf-8"))

    output_task = asyncio.create_task(pipe_container_output())
    input_task = asyncio.create_task(pipe_client_input())

    try:
        done, pending = await asyncio.wait(
            {output_task, input_task},
            return_when=asyncio.FIRST_COMPLETED,
        )
        stop_event.set()
        for task in pending:
            task.cancel()
        await asyncio.gather(*pending, return_exceptions=True)
        for task in done:
            exc = task.exception()
            if exc is not None and not isinstance(exc, (WebSocketDisconnect, asyncio.CancelledError)):
                pass
    except WebSocketDisconnect:
        pass
    finally:
        stop_event.set()
        await asyncio.to_thread(_shutdown_exec_socket, sock)
        try:
            await websocket.close()
        except Exception:
            pass
        service.close()

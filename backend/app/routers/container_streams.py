"""SSE log streaming and WebSocket exec terminal handlers for containers."""

from __future__ import annotations

import asyncio
import io
import json
import socket as stdlib_socket
import threading
from collections.abc import AsyncIterator, Callable
from typing import Any

from fastapi import Request, WebSocket, WebSocketDisconnect
from fastapi.responses import StreamingResponse

from app.dependencies.auth import WS_PROTOCOL


def shutdown_exec_socket(sock: Any) -> None:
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


def build_log_stream_response(
    request: Request,
    container_id: str,
    tail: int,
    service_factory: Callable[[], Any],
) -> StreamingResponse:
    """Create an SSE StreamingResponse tailing Docker container logs."""

    async def event_stream() -> AsyncIterator[str]:
        loop = asyncio.get_running_loop()
        queue: asyncio.Queue[str | None] = asyncio.Queue(maxsize=256)
        stop_event = threading.Event()
        raw_stream_holder: list[Any] = []
        service_holder: list[Any] = []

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
                service = service_factory()
                service_holder.append(service)
            except Exception as exc:
                err_payload = json.dumps({"logs": "", "error": f"Docker unavailable: {exc}"})
                _enqueue(f"data: {err_payload}\n\n")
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
                    err_payload = json.dumps({"logs": "", "error": f"Docker unavailable: {exc}"})
                    _enqueue(f"data: {err_payload}\n\n")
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


async def handle_ws_exec_container(
    websocket: WebSocket,
    container_id: str,
    cmd: str,
    service_factory: Callable[[], Any],
) -> None:
    """Interactive WebSocket terminal attached to a container exec session."""
    await websocket.accept(subprotocol=WS_PROTOCOL)
    try:
        service = service_factory()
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
            task_exc = task.exception()
            if task_exc is not None and not isinstance(
                task_exc, (WebSocketDisconnect, asyncio.CancelledError)
            ):
                pass
    except WebSocketDisconnect:
        pass
    finally:
        stop_event.set()
        await asyncio.to_thread(shutdown_exec_socket, sock)
        try:
            await websocket.close()
        except Exception:
            pass
        service.close()

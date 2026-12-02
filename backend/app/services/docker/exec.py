"""Interactive container exec session and shell resolution mixin."""

from __future__ import annotations

from typing import Any

from docker.errors import APIError, DockerException


class ExecMixin:
    client: Any
    _get_container_or_raise: Any

    def open_exec_session_with_command(
        self, container_id: str, command: list[str]
    ) -> tuple[str, Any]:
        """Open an exec session using a pre-resolved command list, returning (exec_id, socket)."""
        container = self._get_container_or_raise(container_id)
        if container.status != "running":
            raise ValueError("Container must be running to open exec terminal")

        low_level = self.client.api
        try:
            exec_config = low_level.exec_create(
                container=container.id,
                cmd=command,
                stdin=True,
                tty=True,
                workdir="/",
            )
            exec_id = str(exec_config["Id"])
            sock = low_level.exec_start(
                exec_id,
                tty=True,
                stream=False,
                socket=True,
            )
            return exec_id, sock
        except APIError as exc:
            raise ValueError(f"Failed to open exec socket: {exc.explanation}") from exc

    def open_exec_socket_with_command(self, container_id: str, command: list[str]) -> Any:
        """Open an exec socket using a pre-resolved command list."""
        _, sock = self.open_exec_session_with_command(container_id, command)
        return sock

    def resize_exec(self, exec_id: str, cols: int, rows: int) -> None:
        """Resize an active container exec TTY."""
        if not exec_id or cols < 1 or rows < 1:
            return
        try:
            self.client.api.exec_resize(exec_id, height=rows, width=cols)
        except (APIError, DockerException):
            pass

    def resolve_exec_command(self, container_id: str, command: str = "/bin/sh") -> list[str]:
        """Resolve a working interactive shell command for docker exec."""
        container = self._get_container_or_raise(container_id)
        if container.status != "running":
            raise ValueError("Container must be running to open exec terminal")

        candidates = [
            command,
            "/bin/bash",
            "/bin/sh",
            "bash",
            "sh",
            "ash",
        ]
        unique_candidates = [c for i, c in enumerate(candidates) if c and c not in candidates[:i]]

        for shell in unique_candidates:
            try:
                probe = container.exec_run(
                    cmd=[shell, "-c", "printf __ok__"],
                    stdout=True,
                    stderr=True,
                )
                if isinstance(probe, tuple):
                    exit_code = int(probe[0])
                else:
                    exit_code = int(getattr(probe, "exit_code", 1))
                if exit_code == 0:
                    return [shell, "-i"]
            except APIError:
                continue

        raise ValueError("No supported shell found in container image")


"""Managed Docker SDK client lifecycle and shared connection helper."""

from __future__ import annotations

import logging
import threading
from typing import Any

import docker
from docker.errors import DockerException

logger = logging.getLogger(__name__)


class DockerClientManager:
    """Thread-safe shared Docker client with lazy initialization and recovery."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._client: docker.DockerClient | None = None

    def get_client(self) -> docker.DockerClient:
        with self._lock:
            if self._client is None:
                self._client = docker.from_env()
            return self._client

    def reset(self) -> None:
        with self._lock:
            if self._client is not None:
                try:
                    self._client.close()
                except Exception:
                    pass
                self._client = None

    def ping(self) -> bool:
        try:
            return bool(self.get_client().ping())
        except DockerException:
            self.reset()
            raise


docker_client_manager = DockerClientManager()


def get_shared_docker_client() -> Any:
    """Return the shared Docker SDK client."""
    return docker_client_manager.get_client()

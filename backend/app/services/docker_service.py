"""Docker service facade assembling container, compose, exec, and resource mixins.

This module keeps the public ``DockerService`` import path and module-level
``docker`` / ``os`` / ``subprocess`` / ``settings`` bindings intact for callers
and test monkeypatches.
"""

from __future__ import annotations

import os
import subprocess
from typing import Any

import docker

from app.config import settings
from app.services.docker.compose import ComposeMixin
from app.services.docker.containers import ContainerMixin
from app.services.docker.exec import ExecMixin
from app.services.docker.resources import ResourcesMixin

__all__ = [
    "DockerService",
    "docker",
    "os",
    "parse_env_payload",
    "settings",
    "subprocess",
]


class DockerService(ContainerMixin, ComposeMixin, ExecMixin, ResourcesMixin):
    """Service wrapper around Docker SDK operations used by container and resource APIs."""

    def __init__(self, *, connect_docker: bool = True) -> None:
        self.client: Any = docker.from_env() if connect_docker else None

    def close(self) -> None:
        """Close underlying Docker client resources."""
        if self.client is not None:
            self.client.close()


def parse_env_payload(payload: str) -> dict[str, str]:
    """Parse newline-delimited KEY=VALUE content into a dictionary."""
    data: dict[str, str] = {}
    for line in payload.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        if "=" not in stripped:
            continue
        key, value = stripped.split("=", 1)
        data[key.strip()] = value.strip()
    return data

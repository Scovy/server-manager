"""Docker resources router for volume, disk, network, and image management."""

from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.routers._errors import open_docker_service
from app.services.docker_service import DockerService

router = APIRouter(prefix="/api", tags=["docker-resources"])


class CreateVolumePayload(BaseModel):
    name: str = Field(min_length=2, max_length=128)
    labels: dict[str, str] = Field(default_factory=dict)


@router.get("/volumes")
def list_volumes() -> list[dict[str, object]]:
    with open_docker_service(DockerService, catch_all_as_unavailable=True) as service:
        return service.list_volumes()


@router.post("/volumes")
def create_volume(payload: CreateVolumePayload) -> dict[str, object]:
    with open_docker_service(DockerService) as service:
        volume = service.create_volume(payload.name, payload.labels)
        return {"status": "ok", "volume": volume}


@router.delete("/volumes/{volume_name}")
def remove_volume(volume_name: str) -> dict[str, str]:
    with open_docker_service(DockerService) as service:
        service.remove_volume(volume_name)
        return {"status": "ok", "message": "Volume removed"}


@router.get("/disks")
def list_disks() -> list[dict[str, object]]:
    # Host disk inspection does not require Docker Engine.
    with open_docker_service(
        DockerService,
        connect_docker=False,
        unavailable_prefix="Disk scan unavailable",
        catch_all_as_unavailable=True,
    ) as service:
        return service.list_disks()


@router.get("/networks")
def list_networks() -> list[dict[str, object]]:
    with open_docker_service(DockerService, catch_all_as_unavailable=True) as service:
        return service.list_networks()


@router.delete("/networks/{network_id}")
def remove_network(network_id: str) -> dict[str, str]:
    with open_docker_service(DockerService) as service:
        service.remove_network(network_id)
        return {"status": "ok", "message": "Network removed"}


@router.get("/images")
def list_images() -> list[dict[str, object]]:
    with open_docker_service(DockerService, catch_all_as_unavailable=True) as service:
        return service.list_images()


@router.delete("/images/{image_id}")
def remove_image(image_id: str, force: bool = False) -> dict[str, str]:
    with open_docker_service(DockerService) as service:
        service.remove_image(image_id, force=force)
        return {"status": "ok", "message": "Image removed"}


@router.post("/images/prune")
def prune_images() -> dict[str, object]:
    with open_docker_service(DockerService) as service:
        return service.prune_images()

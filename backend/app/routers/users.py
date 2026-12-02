"""Admin-only user management endpoints."""

from __future__ import annotations

import asyncio
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.dependencies.auth import require_admin_user
from app.models.user import User
from app.services.audit_service import record_audit_event
from app.services.auth_service import (
    bump_refresh_version,
    clear_recovery_codes,
    count_unused_recovery_codes,
    get_user_by_id,
    get_user_by_username,
    hash_password,
)

router = APIRouter(prefix="/api/users", tags=["users"])


class UserItemResponse(BaseModel):
    id: int
    username: str
    role: str
    two_factor_enabled: bool
    recovery_codes_remaining: int
    created_at: str


class CreateUserPayload(BaseModel):
    username: str = Field(min_length=2, max_length=64)
    password: str = Field(min_length=8, max_length=256)
    role: Literal["admin", "viewer"] = "viewer"


class UpdateUserPayload(BaseModel):
    role: Literal["admin", "viewer"] | None = None
    password: str | None = Field(default=None, min_length=8, max_length=256)
    reset_2fa: bool = False


async def _count_admins(db: AsyncSession) -> int:
    row = await db.execute(select(func.count(User.id)).where(User.role == "admin"))
    return int(row.scalar_one())


async def _serialize_user_item(db: AsyncSession, user: User) -> UserItemResponse:
    remaining = await count_unused_recovery_codes(db, user.id) if user.totp_secret else 0
    return UserItemResponse(
        id=user.id,
        username=user.username,
        role=user.role,
        two_factor_enabled=bool(user.totp_secret),
        recovery_codes_remaining=remaining,
        created_at=user.created_at.isoformat() if user.created_at else "",
    )


@router.get("", response_model=list[UserItemResponse])
async def list_users(db: AsyncSession = Depends(get_db)) -> list[UserItemResponse]:
    result = await db.execute(select(User).order_by(User.id.asc()))
    users = list(result.scalars().all())
    return [await _serialize_user_item(db, u) for u in users]


@router.post("", response_model=UserItemResponse, status_code=status.HTTP_201_CREATED)
async def create_user(
    payload: CreateUserPayload,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin_user),
) -> UserItemResponse:
    username = payload.username.strip()
    if len(username) < 2:
        raise HTTPException(status_code=400, detail="Username must be at least 2 characters.")
    if await get_user_by_username(db, username) is not None:
        raise HTTPException(status_code=409, detail="Username already exists.")

    hashed = await asyncio.to_thread(hash_password, payload.password)
    user = User(username=username, password=hashed, role=payload.role)
    db.add(user)
    await db.flush()
    await db.refresh(user)
    await record_audit_event(
        db,
        action="user.create",
        target=f"{user.username} ({user.role})",
        user_id=current_user.id,
        request=request,
        success=True,
    )
    return await _serialize_user_item(db, user)


@router.patch("/{user_id}", response_model=UserItemResponse)
async def update_user(
    user_id: int,
    payload: UpdateUserPayload,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin_user),
) -> UserItemResponse:
    user = await get_user_by_id(db, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found.")

    if payload.role is not None and payload.role != user.role:
        if user.role == "admin" and payload.role != "admin":
            if user.id == current_user.id:
                raise HTTPException(status_code=400, detail="You cannot demote your own account.")
            if await _count_admins(db) <= 1:
                raise HTTPException(
                    status_code=400, detail="Cannot demote the last remaining administrator."
                )
        user.role = payload.role

    if payload.password is not None:
        user.password = await asyncio.to_thread(hash_password, payload.password)
        await bump_refresh_version(db, user.id)

    if payload.reset_2fa:
        user.totp_secret = None
        await clear_recovery_codes(db, user.id)
        await bump_refresh_version(db, user.id)

    await db.flush()
    await record_audit_event(
        db,
        action="user.update",
        target=user.username,
        user_id=current_user.id,
        request=request,
        success=True,
    )
    return await _serialize_user_item(db, user)


@router.delete("/{user_id}")
async def delete_user(
    user_id: int,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin_user),
) -> dict[str, str]:
    user = await get_user_by_id(db, user_id)
    if user is None:
        raise HTTPException(status_code=404, detail="User not found.")
    if user.id == current_user.id:
        raise HTTPException(status_code=400, detail="You cannot delete your own account.")
    if user.role == "admin" and await _count_admins(db) <= 1:
        raise HTTPException(
            status_code=400, detail="Cannot delete the last remaining administrator."
        )

    username = user.username
    await clear_recovery_codes(db, user.id)
    await db.delete(user)
    await record_audit_event(
        db,
        action="user.delete",
        target=username,
        user_id=current_user.id,
        request=request,
        success=True,
    )
    return {"status": "ok", "message": f"User '{username}' deleted."}

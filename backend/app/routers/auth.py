"""Authentication router: login, refresh, logout, and 2FA setup/verify."""

from __future__ import annotations

import asyncio
from collections import defaultdict, deque
import time
from typing import Literal

from fastapi import APIRouter, Body, Cookie, Depends, HTTPException, Request, Response, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.dependencies.auth import require_current_user
from app.models.user import User
from app.services.audit_service import record_audit_event
from app.services.auth_service import (
    REFRESH_COOKIE_NAME,
    REFRESH_COOKIE_PATH,
    AuthError,
    authenticate_login,
    build_totp_uri,
    bump_refresh_version,
    change_user_password,
    count_unused_recovery_codes,
    create_initial_admin,
    create_pending_totp,
    decode_refresh_token,
    disable_two_factor,
    extract_refresh_version,
    extract_subject_user_id,
    generate_recovery_codes,
    get_refresh_version,
    get_user_by_id,
    issue_tokens,
    serialize_auth_user,
    verify_or_enable_two_factor,
    verify_password,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])


class _AuthRateLimiter:
    """In-memory sliding-window rate limiter for failed auth/2FA attempts."""

    def __init__(self, max_failures: int, window_seconds: int) -> None:
        self._max_failures = max_failures
        self._window_seconds = window_seconds
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def _prune(self, key: str, now: float) -> deque[float]:
        bucket = self._hits[key]
        cutoff = now - self._window_seconds
        while bucket and bucket[0] < cutoff:
            bucket.popleft()
        return bucket

    def check(self, key: str) -> None:
        now = time.monotonic()
        bucket = self._prune(key, now)
        if len(bucket) >= self._max_failures:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many failed authentication attempts. Please wait a few minutes.",
            )

    def record_failure(self, key: str) -> None:
        now = time.monotonic()
        bucket = self._prune(key, now)
        bucket.append(now)

    def reset(self, key: str) -> None:
        self._hits.pop(key, None)


_login_limiter = _AuthRateLimiter(max_failures=15, window_seconds=300)
_totp_limiter = _AuthRateLimiter(max_failures=10, window_seconds=300)


class AuthUserResponse(BaseModel):
    id: int
    username: str
    role: str
    two_factor_enabled: bool
    recovery_codes_remaining: int = 0


class AuthSuccessResponse(BaseModel):
    status: Literal["ok"] = "ok"
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    expires_in: int
    user: AuthUserResponse
    bootstrap_created: bool = False


class TwoFactorRequiredResponse(BaseModel):
    status: Literal["2fa_required"] = "2fa_required"
    message: str


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=128)
    password: str = Field(min_length=1, max_length=256)
    totp_code: str | None = Field(default=None, max_length=32)


class InitialAdminCreateRequest(BaseModel):
    username: str = Field(min_length=1, max_length=128)
    password: str = Field(min_length=8, max_length=256)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=256)
    new_password: str = Field(min_length=8, max_length=256)


class TwoFactorDisableRequest(BaseModel):
    password: str = Field(min_length=1, max_length=256)
    code: str = Field(min_length=6, max_length=32)


class RecoveryCodesResponse(BaseModel):
    status: Literal["ok"] = "ok"
    recovery_codes: list[str]


class StatusResponse(BaseModel):
    status: Literal["ok"] = "ok"
    message: str


class TwoFactorSetupRequest(BaseModel):
    password: str | None = Field(default=None, max_length=256)


class TwoFactorSetupResponse(BaseModel):
    secret: str
    otpauth_uri: str


class TwoFactorVerifyRequest(BaseModel):
    code: str = Field(min_length=6, max_length=12)


class TwoFactorVerifyResponse(BaseModel):
    status: Literal["verified", "enabled"]
    two_factor_enabled: bool
    access_token: str | None = None
    token_type: Literal["bearer"] | None = None
    expires_in: int | None = None
    user: AuthUserResponse | None = None
    recovery_codes: list[str] | None = None


def _client_key(request: Request, subject: str) -> str:
    forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    client_ip = forwarded or (request.client.host if request.client else "unknown")
    return f"{client_ip}:{subject.strip().lower()}"


def _unauthorized_clearing_cookie(detail: str, *, secure: bool) -> JSONResponse:
    """Return 401 JSONResponse with refresh_token deletion cookie preserved."""
    resp = JSONResponse(
        status_code=status.HTTP_401_UNAUTHORIZED,
        content={"detail": detail},
    )
    _clear_refresh_cookie(resp, secure=secure)
    return resp


@router.post("/login", response_model=AuthSuccessResponse | TwoFactorRequiredResponse)
async def login(
    payload: LoginRequest,
    response: Response,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> AuthSuccessResponse | TwoFactorRequiredResponse:
    """Authenticate credentials and issue JWT access + refresh tokens."""
    rate_key = _client_key(request, payload.username)
    _login_limiter.check(rate_key)
    try:
        result = await authenticate_login(
            db,
            username=payload.username,
            password=payload.password,
            totp_code=payload.totp_code,
        )
    except AuthError as exc:
        _login_limiter.record_failure(rate_key)
        await record_audit_event(
            db, action="auth.login", target=payload.username.strip(), request=request, success=False
        )
        await db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=str(exc)) from exc

    if result.two_factor_required:
        return TwoFactorRequiredResponse(
            message="Two-factor authentication code is required to complete login.",
        )

    _login_limiter.reset(rate_key)
    await record_audit_event(
        db,
        action="auth.login",
        target=result.user.username,
        user_id=result.user.id,
        request=request,
        success=True,
    )
    refresh_version = await get_refresh_version(db, result.user.id)
    tokens = issue_tokens(result.user, refresh_version)
    _set_refresh_cookie(response, tokens.refresh_token, secure=_is_secure_request(request))

    return AuthSuccessResponse(
        access_token=tokens.access_token,
        expires_in=tokens.expires_in,
        user=AuthUserResponse(**serialize_auth_user(result.user)),
    )


@router.post("/bootstrap", response_model=AuthSuccessResponse)
async def bootstrap_initial_admin(
    payload: InitialAdminCreateRequest,
    response: Response,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> AuthSuccessResponse:
    """Create the first admin account for a newly initialized instance and sign in immediately."""
    try:
        user = await create_initial_admin(db, username=payload.username, password=payload.password)
    except AuthError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    refresh_version = await get_refresh_version(db, user.id)
    tokens = issue_tokens(user, refresh_version)
    _set_refresh_cookie(response, tokens.refresh_token, secure=_is_secure_request(request))

    return AuthSuccessResponse(
        access_token=tokens.access_token,
        expires_in=tokens.expires_in,
        user=AuthUserResponse(**serialize_auth_user(user)),
        bootstrap_created=True,
    )


@router.post("/refresh", response_model=AuthSuccessResponse)
async def refresh(
    response: Response,
    request: Request,
    refresh_token: str | None = Cookie(default=None, alias=REFRESH_COOKIE_NAME),
    db: AsyncSession = Depends(get_db),
) -> AuthSuccessResponse | JSONResponse:
    """Rotate refresh cookie and issue a fresh access token."""
    secure = _is_secure_request(request)
    if not refresh_token:
        return _unauthorized_clearing_cookie("Missing refresh token.", secure=secure)

    try:
        payload = decode_refresh_token(refresh_token)
        user_id = extract_subject_user_id(payload)
        token_version = extract_refresh_version(payload)
    except AuthError as exc:
        return _unauthorized_clearing_cookie(str(exc), secure=secure)

    user = await get_user_by_id(db, user_id)
    if user is None:
        return _unauthorized_clearing_cookie(
            "Authenticated user no longer exists.", secure=secure
        )

    current_version = await get_refresh_version(db, user.id)
    if token_version != current_version:
        return _unauthorized_clearing_cookie(
            "Session was revoked. Please sign in again.", secure=secure
        )

    # Rotate refresh version on each refresh so old stolen refresh cookies cannot be replayed.
    next_version = await bump_refresh_version(db, user.id)
    tokens = issue_tokens(user, next_version)
    _set_refresh_cookie(response, tokens.refresh_token, secure=secure)

    return AuthSuccessResponse(
        access_token=tokens.access_token,
        expires_in=tokens.expires_in,
        user=AuthUserResponse(**serialize_auth_user(user)),
    )


@router.post("/logout", response_model=StatusResponse)
async def logout(
    response: Response,
    request: Request,
    refresh_token: str | None = Cookie(default=None, alias=REFRESH_COOKIE_NAME),
    db: AsyncSession = Depends(get_db),
) -> StatusResponse:
    """Invalidate refresh session for current token and clear auth cookie."""
    secure = _is_secure_request(request)

    if refresh_token:
        try:
            payload = decode_refresh_token(refresh_token)
            user_id = extract_subject_user_id(payload)
        except AuthError:
            user_id = None

        if user_id is not None:
            user = await get_user_by_id(db, user_id)
            if user is not None:
                await bump_refresh_version(db, user.id)

    _clear_refresh_cookie(response, secure=secure)
    return StatusResponse(message="Logged out.")


@router.get("/me", response_model=AuthUserResponse)
async def me(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_current_user),
) -> AuthUserResponse:
    """Return current authenticated user profile."""
    remaining = (
        await count_unused_recovery_codes(db, current_user.id)
        if current_user.totp_secret
        else 0
    )
    return AuthUserResponse(
        **serialize_auth_user(current_user),
        recovery_codes_remaining=remaining,
    )


@router.post("/change-password", response_model=AuthSuccessResponse)
async def change_password(
    payload: ChangePasswordRequest,
    response: Response,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_current_user),
) -> AuthSuccessResponse:
    """Change current user's password and rotate active refresh sessions."""
    try:
        next_version = await change_user_password(
            db,
            current_user,
            current_password=payload.current_password,
            new_password=payload.new_password,
        )
    except AuthError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    tokens = issue_tokens(current_user, next_version)
    _set_refresh_cookie(response, tokens.refresh_token, secure=_is_secure_request(request))
    await record_audit_event(
        db,
        action="auth.password_change",
        target=current_user.username,
        user_id=current_user.id,
        request=request,
        success=True,
    )
    remaining = (
        await count_unused_recovery_codes(db, current_user.id)
        if current_user.totp_secret
        else 0
    )
    return AuthSuccessResponse(
        access_token=tokens.access_token,
        expires_in=tokens.expires_in,
        user=AuthUserResponse(
            **serialize_auth_user(current_user),
            recovery_codes_remaining=remaining,
        ),
    )


@router.post("/2fa/setup", response_model=TwoFactorSetupResponse)
async def setup_two_factor(
    payload: TwoFactorSetupRequest | None = Body(default=None),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_current_user),
) -> TwoFactorSetupResponse:
    """Generate and return pending TOTP secret + otpauth URI for authenticator apps."""
    if current_user.totp_secret:
        provided_password = payload.password if payload else None
        if not provided_password or not await asyncio.to_thread(
            verify_password, provided_password, current_user.password
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Current password is required to reconfigure two-factor authentication.",
            )

    secret = await create_pending_totp(db, current_user.id)
    return TwoFactorSetupResponse(
        secret=secret,
        otpauth_uri=build_totp_uri(secret, current_user.username),
    )


@router.post("/2fa/verify", response_model=TwoFactorVerifyResponse)
async def verify_two_factor(
    payload: TwoFactorVerifyRequest,
    response: Response,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_current_user),
) -> TwoFactorVerifyResponse:
    """Verify TOTP code and enable 2FA if a pending setup exists."""
    rate_key = _client_key(request, f"totp-{current_user.id}")
    _totp_limiter.check(rate_key)
    try:
        outcome = await verify_or_enable_two_factor(db, current_user, payload.code)
    except AuthError as exc:
        _totp_limiter.record_failure(rate_key)
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    _totp_limiter.reset(rate_key)
    if outcome == "enabled":
        recovery_codes = await generate_recovery_codes(db, current_user.id)
        await record_audit_event(
            db,
            action="auth.2fa_enable",
            target=current_user.username,
            user_id=current_user.id,
            request=request,
            success=True,
        )
        auth_user = AuthUserResponse(
            **serialize_auth_user(current_user),
            recovery_codes_remaining=len(recovery_codes),
        )
        refresh_version = await get_refresh_version(db, current_user.id)
        tokens = issue_tokens(current_user, refresh_version)
        _set_refresh_cookie(response, tokens.refresh_token, secure=_is_secure_request(request))
        return TwoFactorVerifyResponse(
            status=outcome,
            two_factor_enabled=True,
            access_token=tokens.access_token,
            token_type="bearer",
            expires_in=tokens.expires_in,
            user=auth_user,
            recovery_codes=recovery_codes,
        )

    remaining = (
        await count_unused_recovery_codes(db, current_user.id)
        if current_user.totp_secret
        else 0
    )
    return TwoFactorVerifyResponse(
        status=outcome,
        two_factor_enabled=bool(current_user.totp_secret),
        user=AuthUserResponse(
            **serialize_auth_user(current_user),
            recovery_codes_remaining=remaining,
        ),
    )


@router.post("/2fa/disable", response_model=AuthSuccessResponse)
async def disable_two_factor_endpoint(
    payload: TwoFactorDisableRequest,
    response: Response,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_current_user),
) -> AuthSuccessResponse:
    """Disable 2FA after verifying current password and a TOTP or recovery code."""
    rate_key = _client_key(request, f"totp-{current_user.id}")
    _totp_limiter.check(rate_key)
    try:
        next_version = await disable_two_factor(
            db,
            current_user,
            password=payload.password,
            code=payload.code,
        )
    except AuthError as exc:
        _totp_limiter.record_failure(rate_key)
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    _totp_limiter.reset(rate_key)
    await record_audit_event(
        db,
        action="auth.2fa_disable",
        target=current_user.username,
        user_id=current_user.id,
        request=request,
        success=True,
    )
    tokens = issue_tokens(current_user, next_version)
    _set_refresh_cookie(response, tokens.refresh_token, secure=_is_secure_request(request))
    return AuthSuccessResponse(
        access_token=tokens.access_token,
        expires_in=tokens.expires_in,
        user=AuthUserResponse(**serialize_auth_user(current_user), recovery_codes_remaining=0),
    )


@router.post("/2fa/recovery-codes/regenerate", response_model=RecoveryCodesResponse)
async def regenerate_recovery_codes(
    payload: TwoFactorDisableRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_current_user),
) -> RecoveryCodesResponse:
    """Regenerate single-use 2FA recovery codes after password + TOTP verification."""
    if not current_user.totp_secret:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Two-factor authentication is not enabled.",
        )
    rate_key = _client_key(request, f"totp-{current_user.id}")
    _totp_limiter.check(rate_key)

    pw_ok = await asyncio.to_thread(verify_password, payload.password, current_user.password)
    if not pw_ok:
        _totp_limiter.record_failure(rate_key)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current password is incorrect.",
        )
    try:
        await verify_or_enable_two_factor(db, current_user, payload.code)
    except AuthError as exc:
        _totp_limiter.record_failure(rate_key)
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    _totp_limiter.reset(rate_key)
    codes = await generate_recovery_codes(db, current_user.id)
    return RecoveryCodesResponse(recovery_codes=codes)


def _is_secure_request(request: Request) -> bool:
    forwarded_proto = (
        request.headers.get("x-forwarded-proto", "").split(",")[0].strip().lower()
    )
    return request.url.scheme == "https" or forwarded_proto == "https"


def _set_refresh_cookie(response: Response, token: str, *, secure: bool) -> None:
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=token,
        httponly=True,
        secure=secure,
        samesite="lax",
        path=REFRESH_COOKIE_PATH,
        max_age=settings.JWT_REFRESH_TOKEN_EXPIRE_DAYS * 24 * 60 * 60,
    )


def _clear_refresh_cookie(response: Response, *, secure: bool) -> None:
    response.delete_cookie(
        key=REFRESH_COOKIE_NAME,
        path=REFRESH_COOKIE_PATH,
        httponly=True,
        secure=secure,
        samesite="lax",
    )

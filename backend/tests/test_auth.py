"""Tests for auth router: login, refresh/logout, and 2FA endpoints."""

import pyotp
import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.setting import Setting
from app.models.user import User
from app.services.auth_service import hash_password


async def bootstrap_admin(client: AsyncClient, db: AsyncSession, username: str, password: str):
    db.add(Setting(key="setup_initialized", value="true"))
    await db.flush()
    return await client.post(
        "/api/auth/bootstrap",
        json={"username": username, "password": password},
    )


async def test_bootstrap_requires_finished_setup(client: AsyncClient):
    res = await client.post(
        "/api/auth/bootstrap", json={"username": "admin", "password": "test1234"}
    )
    assert res.status_code == 400
    assert "Complete initial setup" in res.json()["detail"]


@pytest.mark.asyncio
async def test_bootstrap_creates_first_admin_account(client: AsyncClient, async_db: AsyncSession):
    res = await bootstrap_admin(client, async_db, "admin", "supersecret")

    assert res.status_code == 200
    payload = res.json()
    assert payload["status"] == "ok"
    assert payload["bootstrap_created"] is True
    assert payload["user"]["username"] == "admin"
    assert payload["user"]["role"] == "admin"
    assert "refresh_token=" in res.headers.get("set-cookie", "")

    row = await async_db.execute(select(User).where(User.username == "admin"))
    user = row.scalar_one_or_none()
    assert user is not None
    assert user.password != "supersecret"


@pytest.mark.asyncio
async def test_login_requires_totp_when_enabled(client: AsyncClient, async_db: AsyncSession):
    secret = pyotp.random_base32()
    async_db.add(
        User(
            username="alice",
            password=hash_password("pass1234"),
            totp_secret=secret,
            role="admin",
        )
    )
    await async_db.flush()

    challenge_res = await client.post(
        "/api/auth/login",
        json={"username": "alice", "password": "pass1234"},
    )
    assert challenge_res.status_code == 200
    assert challenge_res.json()["status"] == "2fa_required"

    invalid_res = await client.post(
        "/api/auth/login",
        json={"username": "alice", "password": "pass1234", "totp_code": "000000"},
    )
    assert invalid_res.status_code == 401

    valid_res = await client.post(
        "/api/auth/login",
        json={
            "username": "alice",
            "password": "pass1234",
            "totp_code": pyotp.TOTP(secret).now(),
        },
    )
    assert valid_res.status_code == 200
    assert valid_res.json()["status"] == "ok"


@pytest.mark.asyncio
async def test_login_requires_explicit_initial_admin_creation(client: AsyncClient):
    res = await client.post(
        "/api/auth/login",
        json={"username": "admin", "password": "supersecret"},
    )

    assert res.status_code == 401
    assert res.json()["detail"] == "Initial admin account has not been created yet."


@pytest.mark.asyncio
async def test_refresh_and_logout_flow(client: AsyncClient, async_db: AsyncSession):
    bootstrap_res = await bootstrap_admin(client, async_db, "admin", "secret123")
    assert bootstrap_res.status_code == 200

    bootstrap_logout_res = await client.post("/api/auth/logout")
    assert bootstrap_logout_res.status_code == 200

    login_res = await client.post(
        "/api/auth/login",
        json={"username": "admin", "password": "secret123"},
    )
    assert login_res.status_code == 200
    assert login_res.json()["status"] == "ok"

    refresh_res = await client.post("/api/auth/refresh")
    assert refresh_res.status_code == 200
    assert refresh_res.json()["status"] == "ok"

    logout_res = await client.post("/api/auth/logout")
    assert logout_res.status_code == 200
    assert logout_res.json()["status"] == "ok"

    refresh_after_logout = await client.post("/api/auth/refresh")
    assert refresh_after_logout.status_code == 401


@pytest.mark.asyncio
async def test_me_and_two_factor_setup_verify(client: AsyncClient, async_db: AsyncSession):
    login_res = await bootstrap_admin(client, async_db, "bob", "pass1234")
    assert login_res.status_code == 200
    payload = login_res.json()
    access_token = payload["access_token"]
    headers = {"Authorization": f"Bearer {access_token}"}

    me_res = await client.get("/api/auth/me", headers=headers)
    assert me_res.status_code == 200
    assert me_res.json()["username"] == "bob"
    assert me_res.json()["two_factor_enabled"] is False

    setup_res = await client.post("/api/auth/2fa/setup", headers=headers)
    assert setup_res.status_code == 200
    setup_payload = setup_res.json()
    assert "secret" in setup_payload
    assert "otpauth://" in setup_payload["otpauth_uri"]

    code = pyotp.TOTP(setup_payload["secret"]).now()
    verify_res = await client.post("/api/auth/2fa/verify", json={"code": code}, headers=headers)
    assert verify_res.status_code == 200
    assert verify_res.json()["status"] == "enabled"
    assert verify_res.json()["two_factor_enabled"] is True
    assert verify_res.json()["access_token"]
    assert verify_res.json()["user"]["two_factor_enabled"] is True
    assert "refresh_token=" in verify_res.headers.get("set-cookie", "")

    refresh_res = await client.post("/api/auth/refresh")
    assert refresh_res.status_code == 200
    assert refresh_res.json()["status"] == "ok"

    row = await async_db.execute(select(User).where(User.username == "bob"))
    user = row.scalar_one_or_none()
    assert user is not None
    assert user.totp_secret is not None


@pytest.mark.asyncio
async def test_refresh_cookie_secure_behind_https_proxy_and_cleared_on_401(
    client: AsyncClient, async_db: AsyncSession
):
    async_db.add(Setting(key="setup_initialized", value="true"))
    await async_db.flush()
    res = await client.post(
        "/api/auth/bootstrap",
        json={"username": "proxyadmin", "password": "secretpassword1"},
        headers={"X-Forwarded-Proto": "https"},
    )
    assert res.status_code == 200
    set_cookie = res.headers.get("set-cookie", "").lower()
    assert "refresh_token=" in set_cookie
    assert "secure" in set_cookie

    # Corrupt refresh token and verify 401 still clears the cookie via Set-Cookie.
    client.cookies.set("refresh_token", "invalid.jwt.token")
    bad_refresh = await client.post("/api/auth/refresh", headers={"X-Forwarded-Proto": "https"})
    assert bad_refresh.status_code == 401
    clear_cookie = bad_refresh.headers.get("set-cookie", "").lower()
    assert "refresh_token=" in clear_cookie
    assert "max-age=0" in clear_cookie or "expires=" in clear_cookie

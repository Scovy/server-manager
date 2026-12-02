"""Tests for v2 features: password change, 2FA recovery/disable, users CRUD,
Docker images/prune, backup schedule/retention, 24h/7d history downsampling,
test webhook, container alerts, and audit logs.
"""

from datetime import timedelta
from unittest.mock import AsyncMock, MagicMock, patch

import pyotp
import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.metrics_history import MetricsHistory
from app.models.setting import Setting
from app.services.alerts import ThresholdAlerts
from app.services.backup_service import BackupService
from app.utils.time import utc_now_naive


@pytest.mark.asyncio
async def test_change_password_and_recovery_codes_and_2fa_disable(
    client: AsyncClient, async_db: AsyncSession
):
    async_db.add(Setting(key="setup_initialized", value="true"))
    await async_db.flush()

    boot = await client.post(
        "/api/auth/bootstrap",
        json={"username": "secadmin", "password": "oldpassword1"},
    )
    assert boot.status_code == 200
    token = boot.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    # Change password
    cp = await client.post(
        "/api/auth/change-password",
        json={"current_password": "oldpassword1", "new_password": "newpassword2"},
        headers=headers,
    )
    assert cp.status_code == 200
    headers = {"Authorization": f"Bearer {cp.json()['access_token']}"}

    # Enable 2FA and collect 8 recovery codes
    setup = await client.post("/api/auth/2fa/setup", headers=headers)
    assert setup.status_code == 200
    secret = setup.json()["secret"]
    totp_code = pyotp.TOTP(secret).now()
    verify = await client.post(
        "/api/auth/2fa/verify", json={"code": totp_code}, headers=headers
    )
    assert verify.status_code == 200
    codes = verify.json()["recovery_codes"]
    assert isinstance(codes, list) and len(codes) == 8

    # Login using a single-use recovery code
    login_rc = await client.post(
        "/api/auth/login",
        json={"username": "secadmin", "password": "newpassword2", "totp_code": codes[0]},
    )
    assert login_rc.status_code == 200
    assert login_rc.json()["status"] == "ok"

    # Reusing the same recovery code fails
    replay_rc = await client.post(
        "/api/auth/login",
        json={"username": "secadmin", "password": "newpassword2", "totp_code": codes[0]},
    )
    assert replay_rc.status_code == 401

    # Disable 2FA using another recovery code
    disable = await client.post(
        "/api/auth/2fa/disable",
        json={"password": "newpassword2", "code": codes[1]},
        headers={"Authorization": f"Bearer {login_rc.json()['access_token']}"},
    )
    assert disable.status_code == 200
    assert disable.json()["user"]["two_factor_enabled"] is False


@pytest.mark.asyncio
async def test_users_crud_and_last_admin_protection(
    client: AsyncClient, admin_session: str
):
    headers = {"Authorization": f"Bearer {admin_session}"}

    res_list = await client.get("/api/users", headers=headers)
    assert res_list.status_code == 200
    initial_users = res_list.json()
    assert len(initial_users) == 1
    admin_id = initial_users[0]["id"]

    # Cannot delete self
    self_del = await client.delete(f"/api/users/{admin_id}", headers=headers)
    assert self_del.status_code == 400

    # Create viewer user
    created = await client.post(
        "/api/users",
        json={"username": "viewer1", "password": "viewerpass1", "role": "viewer"},
        headers=headers,
    )
    assert created.status_code == 201
    uid = created.json()["id"]
    assert created.json()["role"] == "viewer"

    # Promote to admin and reset 2fa
    updated = await client.patch(
        f"/api/users/{uid}",
        json={"role": "admin", "reset_2fa": True},
        headers=headers,
    )
    assert updated.status_code == 200
    assert updated.json()["role"] == "admin"

    # Delete created user
    deleted = await client.delete(f"/api/users/{uid}", headers=headers)
    assert deleted.status_code == 200

    # Audit log recorded user operations
    audit_res = await client.get("/api/audit?action=user.", headers=headers)
    assert audit_res.status_code == 200
    actions = [item["action"] for item in audit_res.json()["items"]]
    assert "user.create" in actions
    assert "user.delete" in actions


@pytest.mark.asyncio
async def test_images_list_and_prune_endpoints(client: AsyncClient, admin_session: str):
    headers = {"Authorization": f"Bearer {admin_session}"}
    with patch("app.routers.docker_resources.DockerService") as mock_svc_cls:
        svc = mock_svc_cls.return_value
        svc.list_images.return_value = [
            {
                "id": "abc123456789",
                "full_id": "sha256:abc123456789",
                "tags": ["nginx:latest"],
                "size_bytes": 104857600,
                "created": "2026-01-01T00:00:00Z",
                "in_use": True,
                "dangling": False,
            }
        ]
        svc.prune_images.return_value = {
            "status": "ok",
            "deleted_count": 2,
            "reclaimed_bytes": 2048000,
        }

        res = await client.get("/api/images", headers=headers)
        assert res.status_code == 200
        assert res.json()[0]["tags"] == ["nginx:latest"]

        prune_res = await client.post("/api/images/prune", headers=headers)
        assert prune_res.status_code == 200
        assert prune_res.json()["deleted_count"] == 2


@pytest.mark.asyncio
async def test_backup_schedule_and_auto_retention(
    client: AsyncClient, admin_session: str, tmp_path, monkeypatch
):
    headers = {"Authorization": f"Bearer {admin_session}"}
    get_res = await client.get("/api/backup/schedule", headers=headers)
    assert get_res.status_code == 200
    assert get_res.json()["enabled"] is False

    put_res = await client.put(
        "/api/backup/schedule",
        json={
            "enabled": True,
            "mode": "config",
            "frequency": "daily",
            "day_of_week": "sun",
            "hour_utc": 4,
            "retention_count": 3,
        },
        headers=headers,
    )
    assert put_res.status_code == 200
    assert put_res.json()["enabled"] is True
    assert put_res.json()["retention_count"] == 3

    # Verify auto-* retention never removes manual backups
    monkeypatch.setattr("app.services.backup_service.settings.BACKUP_DIR", str(tmp_path))
    manual = tmp_path / "config-backup-manual.tar.gz"
    manual.write_bytes(b"manual")
    for idx in range(5):
        f = tmp_path / f"auto-config-backup-2026120{idx}_030000.tar.gz"
        f.write_bytes(b"auto")

    svc = BackupService()
    removed = svc.prune_scheduled_backups(retention_count=2)
    assert removed == 3
    assert manual.exists()
    assert len(list(tmp_path.glob("auto-*.tar.gz"))) == 2


@pytest.mark.asyncio
async def test_metrics_history_range_downsampling_and_test_webhook(
    client: AsyncClient, async_db: AsyncSession, admin_session: str
):
    headers = {"Authorization": f"Bearer {admin_session}"}
    now = utc_now_naive()
    for i in range(150):
        async_db.add(
            MetricsHistory(
                timestamp=now - timedelta(minutes=i * 5),
                cpu_percent=float(i % 100),
                ram_percent=40.0,
                ram_used_mb=1024,
                disk_percent=50.0,
                net_bytes_sent=1000 * i,
                net_bytes_recv=2000 * i,
            )
        )
    await async_db.flush()

    res = await client.get("/api/metrics/history?range=24h&max_points=40", headers=headers)
    assert res.status_code == 200
    data = res.json()
    assert 1 <= len(data) <= 40

    # SSRF guard on test webhook
    bad = await client.post(
        "/api/metrics/alerts/test",
        json={"webhook_url": "http://127.0.0.1:8000/hook"},
        headers=headers,
    )
    assert bad.status_code == 400

    # Successful test webhook delivery (mocked httpx)
    mock_resp = MagicMock()
    mock_resp.raise_for_status = MagicMock()
    mock_client = AsyncMock()
    mock_client.__aenter__.return_value = mock_client
    mock_client.post.return_value = mock_resp

    with patch("app.routers.metrics.httpx.AsyncClient", return_value=mock_client):
        ok = await client.post(
            "/api/metrics/alerts/test",
            json={"webhook_url": "https://example.com/webhook"},
            headers=headers,
        )
    assert ok.status_code == 200
    assert ok.json()["status"] == "ok"


@pytest.mark.asyncio
async def test_container_crash_alerts_deduplication():
    alerts = ThresholdAlerts()
    cfg = {"webhook_url": "https://example.com/hook", "container_alerts_enabled": True}

    mock_resp = MagicMock()
    mock_resp.raise_for_status = MagicMock()
    mock_client = AsyncMock()
    mock_client.__aenter__.return_value = mock_client
    mock_client.post.return_value = mock_resp

    with patch("app.services.alerts.httpx.AsyncClient", return_value=mock_client):
        # First tick: app is running
        await alerts.evaluate_containers({"web": "running"}, cfg)
        assert mock_client.post.call_count == 0

        # Second tick: app crashed -> fires once
        await alerts.evaluate_containers({"web": "exited"}, cfg)
        assert mock_client.post.call_count == 1

        # Third tick: still exited -> deduplicated
        await alerts.evaluate_containers({"web": "exited"}, cfg)
        assert mock_client.post.call_count == 1

        # Fourth tick: recovered -> clears
        await alerts.evaluate_containers({"web": "running"}, cfg)
        assert mock_client.post.call_count == 1

        # Fifth tick: crashes again -> fires again
        await alerts.evaluate_containers({"web": "unhealthy"}, cfg)
        assert mock_client.post.call_count == 2

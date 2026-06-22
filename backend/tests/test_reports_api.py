"""Tests for /api/admin/reports/generate."""

from datetime import date

import pytest

from app.services.auth_service import AuthService

auth_service = AuthService()


def admin_headers() -> dict:
    return {"Authorization": f"Bearer {auth_service.create_jwt(user_id=1, name='Admin', role='admin')}"}


def user_headers() -> dict:
    return {"Authorization": f"Bearer {auth_service.create_jwt(user_id=2, name='Regular', role='user')}"}


@pytest.mark.asyncio
async def test_reports_requires_admin(client):
    today = date.today().isoformat()
    resp = await client.get(
        f"/api/admin/reports/generate?start={today}&end={today}",
        headers=user_headers(),
    )
    assert resp.status_code == 403


@pytest.mark.asyncio
async def test_reports_preview_returns_markdown(client):
    today = date.today().isoformat()
    resp = await client.get(
        f"/api/admin/reports/generate?start={today}&end={today}",
        headers=admin_headers(),
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["period_start"] == today
    assert data["period_end"] == today
    md = data["markdown"]
    assert "HCT Hub 使用情况报告" in md
    assert "一、用户变化" in md
    assert "二、资源变化" in md
    assert "三、部门使用分析" in md


@pytest.mark.asyncio
async def test_reports_download_returns_file(client):
    today = date.today().isoformat()
    resp = await client.get(
        f"/api/admin/reports/generate?start={today}&end={today}&format=download",
        headers=admin_headers(),
    )
    assert resp.status_code == 200
    assert resp.headers["content-type"].startswith("text/markdown")
    assert "attachment" in resp.headers["content-disposition"]
    assert ".md" in resp.headers["content-disposition"]
    assert "HCT Hub 使用情况报告" in resp.text


@pytest.mark.asyncio
async def test_reports_rejects_inverted_range(client):
    resp = await client.get(
        "/api/admin/reports/generate?start=2026-05-25&end=2026-05-01",
        headers=admin_headers(),
    )
    assert resp.status_code == 400


@pytest.mark.asyncio
async def test_reports_rejects_bad_date(client):
    resp = await client.get(
        "/api/admin/reports/generate?start=not-a-date&end=2026-05-01",
        headers=admin_headers(),
    )
    assert resp.status_code == 400

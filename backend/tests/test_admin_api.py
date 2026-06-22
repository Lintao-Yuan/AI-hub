import pytest

from app.services.auth_service import AuthService

auth_service = AuthService()


def get_admin_headers() -> dict:
    token = auth_service.create_jwt(user_id=1, name="Admin", role="admin")
    return {"Authorization": f"Bearer {token}"}


def get_user_headers() -> dict:
    token = auth_service.create_jwt(user_id=2, name="Regular", role="user")
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_admin_events_requires_admin(client):
    resp = await client.get("/api/admin/events", headers=get_user_headers())
    assert resp.status_code == 403


@pytest.mark.asyncio
async def test_admin_events_allowed(client):
    resp = await client.get("/api/admin/events", headers=get_admin_headers())
    assert resp.status_code == 200
    data = resp.json()
    assert "items" in data
    assert "total" in data


@pytest.mark.asyncio
async def test_admin_users_requires_admin(client):
    resp = await client.get("/api/admin/users", headers=get_user_headers())
    assert resp.status_code == 403


@pytest.mark.asyncio
async def test_admin_users_allowed(client):
    resp = await client.get("/api/admin/users", headers=get_admin_headers())
    assert resp.status_code == 200
    data = resp.json()
    assert "items" in data

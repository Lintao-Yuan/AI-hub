import pytest

from app.services.auth_service import AuthService

auth_service = AuthService()


def get_auth_headers(user_id: int = 1, role: str = "user") -> dict:
    token = auth_service.create_jwt(user_id=user_id, name="Test User", role=role)
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_list_skills_requires_auth(client):
    resp = await client.get("/api/skills")
    assert resp.status_code == 401  # No auth header


@pytest.mark.asyncio
async def test_list_skills_empty(client):
    resp = await client.get("/api/skills", headers=get_auth_headers())
    assert resp.status_code == 200
    data = resp.json()
    assert data["items"] == []
    assert data["total"] == 0


@pytest.mark.asyncio
async def test_create_skill(client):
    headers = get_auth_headers()
    resp = await client.post(
        "/api/skills",
        json={"name": "test-skill", "display_name": "Test Skill", "description": "A test", "tags": ["dev"]},
        headers=headers,
    )
    assert resp.status_code == 201
    data = resp.json()
    assert data["name"] == "test-skill"
    assert data["status"] == "draft"


@pytest.mark.asyncio
async def test_create_duplicate_skill(client):
    headers = get_auth_headers()
    # Create first
    await client.post(
        "/api/skills",
        json={"name": "dup-skill", "display_name": "Dup"},
        headers=headers,
    )
    # Create duplicate
    resp = await client.post(
        "/api/skills",
        json={"name": "dup-skill", "display_name": "Dup"},
        headers=headers,
    )
    assert resp.status_code == 409


@pytest.mark.asyncio
async def test_get_skill_not_found(client):
    resp = await client.get("/api/skills/nonexistent", headers=get_auth_headers())
    assert resp.status_code == 404


@pytest.mark.asyncio
async def test_manifest_empty(client):
    resp = await client.get("/api/skills/manifest", headers=get_auth_headers())
    assert resp.status_code == 200
    data = resp.json()
    assert data["skills"] == {}


@pytest.mark.asyncio
async def test_install_skill_endpoint(client):
    headers = get_auth_headers()
    # Must create skill first
    await client.post(
        "/api/skills",
        json={"name": "installable-skill", "display_name": "Installable"},
        headers=headers,
    )
    resp = await client.post("/api/skills/installable-skill/install", json={"source": "cli"}, headers=headers)
    assert resp.status_code == 204


@pytest.mark.asyncio
async def test_uninstall_skill_endpoint(client):
    headers = get_auth_headers()
    await client.post(
        "/api/skills",
        json={"name": "removable-skill", "display_name": "Removable"},
        headers=headers,
    )
    await client.post("/api/skills/removable-skill/install", json={"source": "cli"}, headers=headers)
    resp = await client.delete("/api/skills/removable-skill/install", headers=headers)
    assert resp.status_code == 204

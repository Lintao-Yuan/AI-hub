"""Skill 版本控制端到端测试 — manifest / versions API / rollback / yank。

覆盖关键决策:
- 决策 #3: 管理员或原作者可以执行 rollback / yank,其他人 403
- 决策 #4: yank 后已装用户保留(不强制升降级);yank 的版本不能成为 current
- manifest 跟随 resources.current_version_id 而非 resources.content_hash
"""

import tempfile

import pytest

from app.config import settings
from app.models.resource import Resource, ResourceVersion, Skill
from app.models.user import User
from app.services.auth_service import AuthService
from app.services.storage_service import create_version_with_snapshot

auth_service = AuthService()


def _headers(*, user_id: int, role: str = "user") -> dict:
    token = auth_service.create_jwt(user_id=user_id, name=f"u{user_id}", role=role)
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
def isolated_storage(tmp_path, monkeypatch):
    """Each test gets its own storage_root so snapshots don't pollute each other."""
    monkeypatch.setattr(settings, "storage_root", str(tmp_path / "storage"))


@pytest.fixture
async def published_skill(db_session, isolated_storage):
    """Create a skill with two published versions: 1.0.0 (older) and 1.1.0 (current)."""
    # Need a user row so author_id is valid
    user = User(
        id=42,
        name="Alice",
        email="alice@example.com",
        role="user",
        feishu_open_id="ou_alice_42",
    )
    db_session.add(user)
    await db_session.flush()

    skill = Skill(
        name="lark-demo",
        display_name="Lark Demo",
        description="demo",
        author_id=42,
        status="published",
        visibility="public",
        content_hash="hash-v1",
        files_json='{"SKILL.md": "v1 content"}',
    )
    db_session.add(skill)
    await db_session.flush()

    v1 = await create_version_with_snapshot(
        db_session,
        resource=skill,
        version="1.0.0",
        content_hash="hash-v1",
        files={"SKILL.md": "v1 content"},
        author_id=42,
        changelog="initial",
    )
    v2 = await create_version_with_snapshot(
        db_session,
        resource=skill,
        version="1.1.0",
        content_hash="hash-v2",
        files={"SKILL.md": "v2 content"},
        author_id=42,
        changelog="improvement",
    )
    skill.content_hash = "hash-v2"  # Resource hash should track current version after publish
    await db_session.commit()
    return skill, v1, v2


@pytest.mark.asyncio
async def test_manifest_uses_current_version(client, published_skill):
    """manifest 应该返回 current_version 的 hash,而非 Resource.content_hash 的旧值。"""
    skill, v1, _v2 = published_skill
    resp = await client.get("/api/skills/manifest", headers=_headers(user_id=99))
    assert resp.status_code == 200
    data = resp.json()
    # current_version_id 指向 v2,所以 hash 应该是 v2 的
    assert data["skills"]["lark-demo"] == "hash-v2"


@pytest.mark.asyncio
async def test_list_versions_returns_both(client, published_skill):
    """GET /api/skills/{name}/versions 应该列出所有版本,标注 current。"""
    resp = await client.get(
        "/api/skills/lark-demo/versions", headers=_headers(user_id=99)
    )
    assert resp.status_code == 200
    data = resp.json()
    assert len(data["items"]) == 2
    versions = {item["version"]: item for item in data["items"]}
    assert versions["1.1.0"]["is_current"] is True
    assert versions["1.0.0"]["is_current"] is False


@pytest.mark.asyncio
async def test_rollback_by_admin_succeeds(client, published_skill, db_session):
    """决策 #3:管理员可以回退。"""
    skill, v1, _v2 = published_skill
    resp = await client.post(
        f"/api/admin/skills/{skill.id}/rollback",
        json={"version_id": v1.id},
        headers=_headers(user_id=1, role="admin"),
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["version"] == "1.0.0"

    # manifest 应该立刻跟着回退
    m = await client.get("/api/skills/manifest", headers=_headers(user_id=99))
    assert m.json()["skills"]["lark-demo"] == "hash-v1"


@pytest.mark.asyncio
async def test_rollback_by_author_succeeds(client, published_skill):
    """决策 #3:原作者也可以回退。"""
    skill, v1, _v2 = published_skill
    resp = await client.post(
        f"/api/admin/skills/{skill.id}/rollback",
        json={"version_id": v1.id},
        headers=_headers(user_id=42, role="user"),  # author_id=42
    )
    assert resp.status_code == 200


@pytest.mark.asyncio
async def test_rollback_by_other_user_forbidden(client, published_skill):
    """非管理员、非作者无权回退。"""
    skill, v1, _v2 = published_skill
    resp = await client.post(
        f"/api/admin/skills/{skill.id}/rollback",
        json={"version_id": v1.id},
        headers=_headers(user_id=999, role="user"),
    )
    assert resp.status_code == 403


@pytest.mark.asyncio
async def test_cannot_rollback_to_yanked_version(client, published_skill):
    """已 yank 的版本不能被设为 current。"""
    skill, v1, _v2 = published_skill
    # 先把 v1 yank
    yank_resp = await client.post(
        f"/api/admin/skills/{skill.id}/yank",
        json={"version_id": v1.id, "yanked": True},
        headers=_headers(user_id=1, role="admin"),
    )
    assert yank_resp.status_code == 200

    # 试图回退到 yanked 版本应该被拒
    resp = await client.post(
        f"/api/admin/skills/{skill.id}/rollback",
        json={"version_id": v1.id},
        headers=_headers(user_id=1, role="admin"),
    )
    assert resp.status_code == 400


@pytest.mark.asyncio
async def test_cannot_yank_current_version(client, published_skill):
    """当前版本不能直接 yank,必须先回退到别的版本(决策 #4 温和策略)。"""
    skill, _v1, v2 = published_skill  # v2 is current
    resp = await client.post(
        f"/api/admin/skills/{skill.id}/yank",
        json={"version_id": v2.id, "yanked": True},
        headers=_headers(user_id=1, role="admin"),
    )
    assert resp.status_code == 400


@pytest.mark.asyncio
async def test_yank_non_current_version_succeeds(client, published_skill):
    """非当前版本可以 yank,manifest 不受影响(决策 #4)。"""
    skill, v1, _v2 = published_skill  # v2 is current, v1 not
    resp = await client.post(
        f"/api/admin/skills/{skill.id}/yank",
        json={"version_id": v1.id, "yanked": True},
        headers=_headers(user_id=1, role="admin"),
    )
    assert resp.status_code == 200
    assert resp.json()["is_yanked"] is True

    # manifest 仍然返回 v2 (current 未变)
    m = await client.get("/api/skills/manifest", headers=_headers(user_id=99))
    assert m.json()["skills"]["lark-demo"] == "hash-v2"


@pytest.mark.asyncio
async def test_yank_can_be_undone(client, published_skill):
    """yank 可以撤销(yanked=False)。"""
    skill, v1, _v2 = published_skill
    await client.post(
        f"/api/admin/skills/{skill.id}/yank",
        json={"version_id": v1.id, "yanked": True},
        headers=_headers(user_id=1, role="admin"),
    )
    resp = await client.post(
        f"/api/admin/skills/{skill.id}/yank",
        json={"version_id": v1.id, "yanked": False},
        headers=_headers(user_id=1, role="admin"),
    )
    assert resp.status_code == 200
    assert resp.json()["is_yanked"] is False

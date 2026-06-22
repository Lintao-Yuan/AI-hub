import pytest
from sqlalchemy import select

from app.models.skill import Skill
from app.models.tag import Tag
from app.services.skill_service import SkillService


@pytest.mark.asyncio
async def test_create_skill(db_session):
    service = SkillService(db_session)
    skill = await service.create_skill(
        author_id=1,
        name="test-skill",
        display_name="Test Skill",
        description="A test skill",
        tags=["development", "testing"],
    )
    assert skill.id is not None
    assert skill.name == "test-skill"
    assert skill.status == "draft"

    tags = await service.get_skill_tags(skill.id)
    assert set(tags) == {"development", "testing"}


@pytest.mark.asyncio
async def test_list_skills(db_session):
    service = SkillService(db_session)
    # Create a published skill
    skill = await service.create_skill(author_id=1, name="pub-skill", display_name="Published Skill")
    skill.status = "published"
    await db_session.commit()

    skills, total = await service.list_skills()
    assert total == 1
    assert skills[0].name == "pub-skill"


@pytest.mark.asyncio
async def test_search_skills(db_session):
    service = SkillService(db_session)
    skill = await service.create_skill(author_id=1, name="lark-doc", display_name="飞书文档")
    skill.status = "published"
    await db_session.commit()

    results, total = await service.search_skills(q="飞书")
    assert total == 1
    assert results[0].name == "lark-doc"

    results, total = await service.search_skills(q="nonexistent")
    assert total == 0


@pytest.mark.asyncio
async def test_manifest(db_session):
    service = SkillService(db_session)
    skill = await service.create_skill(author_id=1, name="my-skill", display_name="My Skill")
    skill.status = "published"
    skill.content_hash = "abc123"
    await db_session.commit()

    manifest = await service.get_manifest()
    assert manifest == {"my-skill": "abc123"}


@pytest.mark.asyncio
async def test_install_uninstall(db_session):
    service = SkillService(db_session)
    skill = await service.create_skill(author_id=1, name="installable", display_name="Installable")
    skill.status = "published"
    await db_session.commit()

    await service.record_install(user_id=99, skill_name="installable", source="cli")
    await db_session.refresh(skill)
    assert skill.install_count == 1

    # Duplicate install should not increment
    await service.record_install(user_id=99, skill_name="installable", source="cli")
    await db_session.refresh(skill)
    assert skill.install_count == 1

    await service.record_uninstall(user_id=99, skill_name="installable")
    await db_session.refresh(skill)
    assert skill.install_count == 0

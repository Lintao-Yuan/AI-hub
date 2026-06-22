from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.middleware.auth import get_current_user
from app.models.resource import McpSpec, PluginSpec, Resource, ResourceInstall, ResourceStar
from app.models.skill import Skill
from app.models.star import SkillStar
from app.models.tag import SkillTag, Tag
from app.schemas.mcp import McpListResponse
from app.schemas.plugin import PluginListResponse
from app.schemas.skill import SkillListResponse, SkillResponse
from app.services.mcp_service import _to_response as _mcp_to_response
from app.services.plugin_service import _to_response as _plugin_to_response

router = APIRouter(tags=["stars"])


# ---------- helpers ----------

async def _get_skill_tags(db: AsyncSession, skill_id: int) -> list[str]:
    result = await db.execute(
        select(Tag.name).join(SkillTag, SkillTag.tag_id == Tag.id).where(SkillTag.skill_id == skill_id)
    )
    return list(result.scalars().all())


async def _skill_to_response(db: AsyncSession, skill: Skill) -> SkillResponse:
    tags = await _get_skill_tags(db, skill.id)
    resp = SkillResponse.model_validate(skill)
    resp.tags = tags
    return resp


# ---------- star / unstar ----------

@router.post("/api/skills/{name}/star", status_code=201)
async def star_skill(
    name: str,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Add a skill to the current user's favourites."""
    skill = (await db.execute(select(Skill).where(Skill.name == name))).scalar_one_or_none()
    if not skill:
        raise HTTPException(status_code=404, detail=f"Skill '{name}' not found")

    # check duplicate
    existing = (
        await db.execute(
            select(SkillStar).where(SkillStar.user_id == current_user["sub"], SkillStar.skill_id == skill.id)
        )
    ).scalar_one_or_none()
    if existing:
        raise HTTPException(status_code=409, detail="Already starred")

    db.add(SkillStar(user_id=current_user["sub"], skill_id=skill.id))
    skill.star_count = (skill.star_count or 0) + 1
    await db.commit()
    return {"ok": True}


@router.delete("/api/skills/{name}/star", status_code=204)
async def unstar_skill(
    name: str,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Remove a skill from the current user's favourites."""
    skill = (await db.execute(select(Skill).where(Skill.name == name))).scalar_one_or_none()
    if not skill:
        raise HTTPException(status_code=404, detail=f"Skill '{name}' not found")

    result = await db.execute(
        delete(SkillStar).where(SkillStar.user_id == current_user["sub"], SkillStar.skill_id == skill.id)
    )
    if result.rowcount == 0:  # type: ignore[attr-defined]
        raise HTTPException(status_code=404, detail="Star record not found")

    skill.star_count = max((skill.star_count or 0) - 1, 0)
    await db.commit()


# ---------- my stars / my published ----------

@router.get("/api/me/stars", response_model=SkillListResponse)
async def my_stars(
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Return skills the current user has starred."""
    query = (
        select(Skill)
        .join(SkillStar, SkillStar.skill_id == Skill.id)
        .where(SkillStar.user_id == current_user["sub"])
        .order_by(SkillStar.created_at.desc())
    )
    result = await db.execute(query)
    skills = list(result.scalars().all())

    items = [await _skill_to_response(db, s) for s in skills]
    return SkillListResponse(items=items, total=len(items), page=1, page_size=len(items))


@router.get("/api/me/published", response_model=SkillListResponse)
async def my_published(
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Return skills authored by the current user."""
    query = (
        select(Skill)
        .where(Skill.author_id == current_user["sub"])
        .order_by(Skill.created_at.desc())
    )
    result = await db.execute(query)
    skills = list(result.scalars().all())

    items = [await _skill_to_response(db, s) for s in skills]
    return SkillListResponse(items=items, total=len(items), page=1, page_size=len(items))


@router.get("/api/me/install-counts")
async def my_install_counts(
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Return per-resource-type install counts + published count for the current user.

    Used by the /profile stats tab. Skills/MCP/Plugin counts come from
    `resource_installs`, joined with `resources.type`. Published count comes
    from `resources.author_id = me`.
    """
    user_id = current_user["sub"]

    install_rows = (
        await db.execute(
            select(Resource.type, func.count(ResourceInstall.id))
            .join(Resource, Resource.id == ResourceInstall.resource_id)
            .where(ResourceInstall.user_id == user_id)
            .group_by(Resource.type)
        )
    ).all()
    install_by_type = {row[0]: row[1] for row in install_rows}

    published_total = (
        await db.execute(
            select(func.count(Resource.id)).where(Resource.author_id == user_id)
        )
    ).scalar() or 0

    return {
        "skills": int(install_by_type.get("skill", 0)),
        "mcps": int(install_by_type.get("mcp", 0)),
        "plugins": int(install_by_type.get("plugin", 0)),
        "published": int(published_total),
    }


# ---------- my installed (per resource type) ----------

@router.get("/api/me/installed-skills", response_model=SkillListResponse)
async def my_installed_skills(
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Return Skills the current user has actually installed (by platform records)."""
    query = (
        select(Skill)
        .join(ResourceInstall, ResourceInstall.resource_id == Skill.id)
        .where(ResourceInstall.user_id == current_user["sub"])
        .order_by(ResourceInstall.installed_at.desc())
    )
    skills = list((await db.execute(query)).scalars().all())
    items = [await _skill_to_response(db, s) for s in skills]
    return SkillListResponse(items=items, total=len(items), page=1, page_size=len(items))


@router.get("/api/me/installed-mcp", response_model=McpListResponse)
async def my_installed_mcps(
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Return MCP servers the current user has actually installed."""
    query = (
        select(Resource, McpSpec)
        .join(McpSpec, McpSpec.resource_id == Resource.id)
        .join(ResourceInstall, ResourceInstall.resource_id == Resource.id)
        .where(Resource.type == "mcp", ResourceInstall.user_id == current_user["sub"])
        .order_by(ResourceInstall.installed_at.desc())
    )
    rows = (await db.execute(query)).all()
    items = [_mcp_to_response(r, s) for (r, s) in rows]
    return McpListResponse(items=items, total=len(items), page=1, page_size=len(items))


@router.get("/api/me/installed-plugin", response_model=PluginListResponse)
async def my_installed_plugins(
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Return Plugins the current user has actually installed."""
    query = (
        select(Resource, PluginSpec)
        .join(PluginSpec, PluginSpec.resource_id == Resource.id)
        .join(ResourceInstall, ResourceInstall.resource_id == Resource.id)
        .where(Resource.type == "plugin", ResourceInstall.user_id == current_user["sub"])
        .order_by(ResourceInstall.installed_at.desc())
    )
    rows = (await db.execute(query)).all()
    items = [_plugin_to_response(r, s) for (r, s) in rows]
    return PluginListResponse(items=items, total=len(items), page=1, page_size=len(items))


# ---------- MCP / Plugin star + unstar (复用 ResourceStar 通用表) ----------

async def _star_resource(db: AsyncSession, user_id: int, name: str, type_: str):
    res = (
        await db.execute(select(Resource).where(Resource.name == name, Resource.type == type_))
    ).scalar_one_or_none()
    if not res:
        raise HTTPException(status_code=404, detail=f"{type_} '{name}' not found")
    existing = (
        await db.execute(
            select(ResourceStar).where(ResourceStar.user_id == user_id, ResourceStar.resource_id == res.id)
        )
    ).scalar_one_or_none()
    if existing:
        raise HTTPException(status_code=409, detail="Already starred")
    db.add(ResourceStar(user_id=user_id, resource_id=res.id))
    res.star_count = (res.star_count or 0) + 1
    await db.commit()
    return {"ok": True}


async def _unstar_resource(db: AsyncSession, user_id: int, name: str, type_: str):
    res = (
        await db.execute(select(Resource).where(Resource.name == name, Resource.type == type_))
    ).scalar_one_or_none()
    if not res:
        raise HTTPException(status_code=404, detail=f"{type_} '{name}' not found")
    result = await db.execute(
        delete(ResourceStar).where(ResourceStar.user_id == user_id, ResourceStar.resource_id == res.id)
    )
    if result.rowcount == 0:  # type: ignore[attr-defined]
        raise HTTPException(status_code=404, detail="Star record not found")
    res.star_count = max((res.star_count or 0) - 1, 0)
    await db.commit()


@router.post("/api/mcp/{name}/star", status_code=201)
async def star_mcp(
    name: str,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    return await _star_resource(db, current_user["sub"], name, "mcp")


@router.delete("/api/mcp/{name}/star", status_code=204)
async def unstar_mcp(
    name: str,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await _unstar_resource(db, current_user["sub"], name, "mcp")


@router.post("/api/plugin/{name}/star", status_code=201)
async def star_plugin(
    name: str,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    return await _star_resource(db, current_user["sub"], name, "plugin")


@router.delete("/api/plugin/{name}/star", status_code=204)
async def unstar_plugin(
    name: str,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await _unstar_resource(db, current_user["sub"], name, "plugin")


@router.get("/api/me/starred-mcp", response_model=McpListResponse)
async def my_starred_mcps(
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Return MCP servers the current user has starred."""
    query = (
        select(Resource, McpSpec)
        .join(McpSpec, McpSpec.resource_id == Resource.id)
        .join(ResourceStar, ResourceStar.resource_id == Resource.id)
        .where(Resource.type == "mcp", ResourceStar.user_id == current_user["sub"])
        .order_by(ResourceStar.created_at.desc())
    )
    rows = (await db.execute(query)).all()
    items = [_mcp_to_response(r, s) for (r, s) in rows]
    return McpListResponse(items=items, total=len(items), page=1, page_size=len(items))


@router.get("/api/me/starred-plugin", response_model=PluginListResponse)
async def my_starred_plugins(
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Return Plugins the current user has starred."""
    query = (
        select(Resource, PluginSpec)
        .join(PluginSpec, PluginSpec.resource_id == Resource.id)
        .join(ResourceStar, ResourceStar.resource_id == Resource.id)
        .where(Resource.type == "plugin", ResourceStar.user_id == current_user["sub"])
        .order_by(ResourceStar.created_at.desc())
    )
    rows = (await db.execute(query)).all()
    items = [_plugin_to_response(r, s) for (r, s) in rows]
    return PluginListResponse(items=items, total=len(items), page=1, page_size=len(items))

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models.event import UsageEvent
from app.models.skill import Skill
from app.models.tag import SkillTag, Tag
from app.models.user import User
from app.schemas.skill import SkillResponse

router = APIRouter(prefix="/api/stats", tags=["stats"])


# ---------- helpers ----------

async def _get_skill_tags(db: AsyncSession, skill_id: int) -> list[str]:
    result = await db.execute(
        select(Tag.name).join(SkillTag, SkillTag.tag_id == Tag.id).where(SkillTag.skill_id == skill_id)
    )
    return list(result.scalars().all())


async def _skills_to_response(db: AsyncSession, skills: list[Skill]) -> list[SkillResponse]:
    items: list[SkillResponse] = []
    for s in skills:
        tags = await _get_skill_tags(db, s.id)
        resp = SkillResponse.model_validate(s)
        resp.tags = tags
        items.append(resp)
    # Fill author names
    author_ids = {r.author_id for r in items if r.author_id}
    if author_ids:
        result = await db.execute(select(User.id, User.name).where(User.id.in_(author_ids)))
        name_map = {row.id: row.name for row in result.all()}
        for r in items:
            r.author_name = name_map.get(r.author_id)
    return items


# ---------- inline schemas ----------

class LeaderboardResponse(BaseModel):
    type: str
    items: list[SkillResponse]


class FeaturedResponse(BaseModel):
    featured: list[SkillResponse]
    department_hot: list[SkillResponse]


# ---------- endpoints ----------

@router.get("/leaderboard", response_model=LeaderboardResponse)
async def leaderboard(
    type: str = Query("all", pattern="^(all|weekly|new)$"),
    db: AsyncSession = Depends(get_db),
):
    """
    Public leaderboard.
    - all:    top 20 by install_count
    - weekly: top 20 by install events in the last 7 days
    - new:    20 most recently published skills
    """
    if type == "all":
        query = (
            select(Skill)
            .where(Skill.status == "published")
            .order_by(Skill.install_count.desc())
            .limit(20)
        )
        result = await db.execute(query)
        skills = list(result.scalars().all())

    elif type == "weekly":
        seven_days_ago = datetime.now(timezone.utc) - timedelta(days=7)
        # sub-query: count install events per skill in the last 7 days
        sub = (
            select(
                UsageEvent.skill_id,
                func.count().label("cnt"),
            )
            .where(UsageEvent.event_type == "install", UsageEvent.created_at >= seven_days_ago)
            .group_by(UsageEvent.skill_id)
            .subquery()
        )
        query = (
            select(Skill)
            .join(sub, sub.c.skill_id == Skill.id)
            .where(Skill.status == "published")
            .order_by(sub.c.cnt.desc())
            .limit(20)
        )
        result = await db.execute(query)
        skills = list(result.scalars().all())

    else:  # new
        query = (
            select(Skill)
            .where(Skill.status == "published")
            .order_by(Skill.created_at.desc())
            .limit(20)
        )
        result = await db.execute(query)
        skills = list(result.scalars().all())

    items = await _skills_to_response(db, skills)
    return LeaderboardResponse(type=type, items=items)


@router.get("/featured", response_model=FeaturedResponse)
async def featured(db: AsyncSession = Depends(get_db)):
    """
    Featured skills (featured=True, limit 6) + department hot (placeholder).
    """
    query = (
        select(Skill)
        .where(Skill.featured.is_(True), Skill.status == "published")
        .order_by(Skill.install_count.desc())
        .limit(6)
    )
    result = await db.execute(query)
    skills = list(result.scalars().all())

    items = await _skills_to_response(db, skills)
    # department_hot requires Feishu sync -- return empty for now
    return FeaturedResponse(featured=items, department_hot=[])

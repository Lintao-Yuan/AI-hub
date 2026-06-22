from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.middleware.auth import get_current_user
from app.models.event import ThirdPartyCache
from app.schemas.skill import SkillContentResponse
from app.services.github_service import github_service
from app.services.skill_service import SkillService

router = APIRouter(prefix="/api/github", tags=["github"])

CACHE_TTL_DAYS = 7


@router.get("/{owner}/{repo}", response_model=SkillContentResponse)
async def get_third_party_skill(
    owner: str,
    repo: str,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    # Check cache first
    result = await db.execute(
        select(ThirdPartyCache).where(ThirdPartyCache.github_owner == owner, ThirdPartyCache.github_repo == repo)
    )
    cached = result.scalar_one_or_none()

    now = datetime.now(timezone.utc)
    if cached and cached.expires_at > now:
        return SkillContentResponse(name=f"{owner}/{repo}", content=cached.content, content_hash=cached.content_hash)

    # Fetch from GitHub
    content = await github_service.get_third_party_skill(owner, repo)
    if content is None:
        raise HTTPException(status_code=404, detail=f"SKILL.md not found in {owner}/{repo}")

    content_hash = SkillService.compute_hash(content)

    # Update or create cache
    if cached:
        cached.content = content
        cached.content_hash = content_hash
        cached.cached_at = now
        cached.expires_at = now + timedelta(days=CACHE_TTL_DAYS)
    else:
        cache_entry = ThirdPartyCache(
            github_owner=owner,
            github_repo=repo,
            content=content,
            content_hash=content_hash,
            cached_at=now,
            expires_at=now + timedelta(days=CACHE_TTL_DAYS),
        )
        db.add(cache_entry)

    await db.commit()
    return SkillContentResponse(name=f"{owner}/{repo}", content=content, content_hash=content_hash)

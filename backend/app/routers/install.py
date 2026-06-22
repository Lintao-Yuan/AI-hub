from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.middleware.auth import get_current_user
from app.models.install import SkillInstall
from app.schemas.skill import InstallRequest
from app.services.event_service import EventService
from app.services.skill_service import SkillService

router = APIRouter(prefix="/api/skills", tags=["install"])


@router.post("/{name}/install", status_code=204)
async def install_skill(
    name: str,
    body: InstallRequest = InstallRequest(),
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    service = SkillService(db)
    await service.record_install(user_id=current_user["sub"], skill_name=name, source=body.source, version=body.version)
    event_service = EventService(db)
    skill = await service.get_skill(name)
    await event_service.log_event(
        user_id=current_user["sub"], event_type="install", skill_id=skill.id if skill else None
    )


@router.delete("/{name}/install", status_code=204)
async def uninstall_skill(
    name: str,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    service = SkillService(db)
    await service.record_uninstall(user_id=current_user["sub"], skill_name=name)
    event_service = EventService(db)
    skill = await service.get_skill(name)
    await event_service.log_event(
        user_id=current_user["sub"], event_type="uninstall", skill_id=skill.id if skill else None
    )


@router.get("/{name}/me-installed")
async def my_skill_install_status(
    name: str,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Whether the calling user has an install record for this skill.

    Used by the frontend detail page to poll install/uninstall completion
    after the protocol URL is fired.
    """
    service = SkillService(db)
    skill = await service.get_skill(name)
    if skill is None:
        return {"installed": False}
    row = (
        await db.execute(
            select(SkillInstall).where(
                SkillInstall.user_id == current_user["sub"],
                SkillInstall.skill_id == skill.id,
            )
        )
    ).scalar_one_or_none()
    return {"installed": row is not None}

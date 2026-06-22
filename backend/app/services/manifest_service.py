from app.services.skill_service import SkillService
from sqlalchemy.ext.asyncio import AsyncSession


class ManifestService:
    def __init__(self, db: AsyncSession):
        self.skill_service = SkillService(db)

    async def get_manifest(self) -> dict[str, str]:
        return await self.skill_service.get_manifest()

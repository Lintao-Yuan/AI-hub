from sqlalchemy.ext.asyncio import AsyncSession

from app.models.event import UsageEvent


class EventService:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def log_event(self, user_id: int, event_type: str, skill_id: int | None = None, metadata: dict | None = None) -> None:
        event = UsageEvent(
            user_id=user_id,
            event_type=event_type,
            skill_id=skill_id,
            metadata_=metadata,
        )
        self.db.add(event)
        await self.db.commit()

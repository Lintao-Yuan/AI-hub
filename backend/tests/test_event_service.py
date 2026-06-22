import pytest
from sqlalchemy import select

from app.models.event import UsageEvent
from app.services.event_service import EventService


@pytest.mark.asyncio
async def test_log_event(db_session):
    service = EventService(db_session)
    await service.log_event(user_id=1, event_type="install", skill_id=5, metadata={"source": "cli"})

    result = await db_session.execute(select(UsageEvent))
    events = result.scalars().all()
    assert len(events) == 1
    assert events[0].event_type == "install"
    assert events[0].user_id == 1
    assert events[0].skill_id == 5

from unittest.mock import AsyncMock, patch

import pytest
from sqlalchemy import select

from app.models.department import Department, FeishuSyncLog
from app.services.feishu_sync_service import FeishuSyncService


@pytest.mark.asyncio
async def test_sync_departments(db_session):
    root_response = {
        "code": 0,
        "data": {
            "has_more": False,
            "items": [
                {
                    "open_department_id": "dept_001",
                    "name": "研发部",
                    "parent_department_id": "0",
                    "status": {"is_deleted": False},
                },
                {
                    "open_department_id": "dept_002",
                    "name": "产品部",
                    "parent_department_id": "0",
                    "status": {"is_deleted": False},
                },
            ],
        },
    }
    empty_response = {"code": 0, "data": {"has_more": False, "items": []}}

    async def dept_side_effect(parent_dept_id="0", page_token=""):
        if parent_dept_id == "0":
            return root_response
        return empty_response

    with patch("app.services.feishu_sync_service.feishu_client") as mock:
        mock.get_department_children = AsyncMock(side_effect=dept_side_effect)

        service = FeishuSyncService(db_session)
        log = await service.sync_departments()

        assert log.status == "success"
        assert log.total_count == 2
        assert log.created_count == 2

        result = await db_session.execute(select(Department))
        depts = result.scalars().all()
        assert len(depts) == 2


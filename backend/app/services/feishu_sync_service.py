from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.department import Department, FeishuSyncLog
from app.models.user import User
from app.utils.feishu import feishu_client


class FeishuSyncService:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def sync_departments(self) -> FeishuSyncLog:
        log = FeishuSyncLog(
            sync_type="department",
            status="running",
            started_at=datetime.now(timezone.utc),
        )
        self.db.add(log)
        await self.db.flush()

        total = 0
        created = 0
        updated = 0

        try:
            l1_depts = await self._fetch_all_departments("0")
            for dept_data in l1_depts:
                total += 1
                c, u = await self._upsert_department(dept_data, parent_id=None, level=1, path="")
                created += c
                updated += u

            result = await self.db.execute(select(Department).where(Department.level == 1))
            l1_list = result.scalars().all()
            for l1 in l1_list:
                l2_depts = await self._fetch_all_departments(l1.feishu_dept_id)
                for dept_data in l2_depts:
                    total += 1
                    c, u = await self._upsert_department(
                        dept_data, parent_id=l1.id, level=2, path=str(l1.id)
                    )
                    created += c
                    updated += u

            log.status = "success"
        except Exception as e:
            log.status = "failed"
            log.error_message = str(e)[:2000]

        log.total_count = total
        log.created_count = created
        log.updated_count = updated
        log.finished_at = datetime.now(timezone.utc)
        await self.db.commit()
        return log

    async def sync_users(self) -> FeishuSyncLog:
        log = FeishuSyncLog(
            sync_type="user",
            status="running",
            started_at=datetime.now(timezone.utc),
        )
        self.db.add(log)
        await self.db.flush()

        total = 0
        created = 0
        updated = 0

        try:
            result = await self.db.execute(select(Department))
            all_depts = result.scalars().all()
            dept_map = {d.feishu_dept_id: d for d in all_depts}

            for dept in all_depts:
                users = await self._fetch_all_users(dept.feishu_dept_id)
                for user_data in users:
                    total += 1
                    c, u = await self._upsert_user(user_data, dept, dept_map)
                    created += c
                    updated += u

            log.status = "success"
        except Exception as e:
            log.status = "failed"
            log.error_message = str(e)[:2000]

        log.total_count = total
        log.created_count = created
        log.updated_count = updated
        log.finished_at = datetime.now(timezone.utc)
        await self.db.commit()
        return log

    async def _fetch_all_departments(self, parent_dept_id: str) -> list[dict]:
        items = []
        page_token = ""
        while True:
            resp = await feishu_client.get_department_children(parent_dept_id, page_token)
            data = resp.get("data", {})
            items.extend(data.get("items", []))
            if not data.get("has_more"):
                break
            page_token = data.get("page_token", "")
        return items

    async def _fetch_all_users(self, dept_id: str) -> list[dict]:
        items = []
        page_token = ""
        while True:
            resp = await feishu_client.get_department_users(dept_id, page_token)
            data = resp.get("data", {})
            items.extend(data.get("items", []))
            if not data.get("has_more"):
                break
            page_token = data.get("page_token", "")
        return items

    async def _upsert_department(self, data: dict, parent_id: int | None, level: int, path: str) -> tuple[int, int]:
        feishu_dept_id = data["open_department_id"]
        result = await self.db.execute(select(Department).where(Department.feishu_dept_id == feishu_dept_id))
        existing = result.scalar_one_or_none()

        if existing:
            existing.name = data["name"]
            existing.feishu_parent_dept_id = data.get("parent_department_id")
            existing.parent_id = parent_id
            existing.level = level
            return 0, 1
        else:
            dept = Department(
                name=data["name"],
                feishu_dept_id=feishu_dept_id,
                feishu_parent_dept_id=data.get("parent_department_id"),
                parent_id=parent_id,
                level=level,
                path=path,
            )
            self.db.add(dept)
            await self.db.flush()
            if path:
                dept.path = f"{path}/{dept.id}"
            else:
                dept.path = str(dept.id)
            return 1, 0

    async def _upsert_user(self, data: dict, dept: Department, dept_map: dict) -> tuple[int, int]:
        open_id = data["open_id"]
        result = await self.db.execute(select(User).where(User.feishu_open_id == open_id))
        existing = result.scalar_one_or_none()

        l1_id, l2_id = await self._calc_dept_levels(dept)

        avatar = data.get("avatar", {}).get("avatar_72", "")
        employee_type = data.get("employee_type", {})
        staff_type = employee_type.get("name", "") if isinstance(employee_type, dict) else ""

        fields = {
            "name": data.get("name", ""),
            "en_name": data.get("en_name"),
            "email": data.get("email"),
            "mobile": data.get("mobile"),
            "feishu_user_id": data.get("user_id"),
            "feishu_union_id": data.get("union_id"),
            "department_id": dept.id,
            "level1_dept_id": l1_id,
            "level2_dept_id": l2_id,
            "avatar_url": avatar,
            "job_title": data.get("job_title"),
            "staff_type": staff_type,
        }

        if existing:
            for k, v in fields.items():
                setattr(existing, k, v)
            return 0, 1
        else:
            user = User(feishu_open_id=open_id, **fields)
            self.db.add(user)
            return 1, 0

    async def _calc_dept_levels(self, dept: Department) -> tuple[int | None, int | None]:
        """沿 parent_id 向上走链路,找到 level=1 祖先和 level=2 祖先。

        支持任意层级的部门 (旧实现只处理 level<=2,导致 level=3 及更深的部门
        下的用户 level1_dept_id / level2_dept_id 永远是 NULL)。
        """
        l1_id: int | None = None
        l2_id: int | None = None

        cur: Department | None = dept
        seen: set[int] = set()
        # 沿 parent_id 链一路向上,直到 level=1 或环路
        while cur and cur.id not in seen:
            seen.add(cur.id)
            if cur.level == 1:
                l1_id = cur.id
                break
            if cur.level == 2:
                l2_id = cur.id
            if cur.parent_id is None:
                break
            parent = (
                await self.db.execute(
                    select(Department).where(Department.id == cur.parent_id)
                )
            ).scalar_one_or_none()
            cur = parent

        return l1_id, l2_id

"""InternalAppService — CRUD for /api/apps/*."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Iterable

from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.internal_app import InternalApp
from app.models.user import User
from app.schemas.internal_app import (
    AppCreateRequest,
    AppResponse,
    AppUpdateRequest,
    ChangelogEntry,
)
from app.services.visibility_service import (
    filter_apps_by_user_depts,
    get_app_dept_ids,
    get_apps_dept_ids_map,
    set_app_dept_scope,
)
from app.utils.categories import normalize_category


def _to_response(app: InternalApp, owner_name: str | None = None) -> AppResponse:
    raw_changelog = app.changelog or []
    parsed: list[ChangelogEntry] = []
    for entry in raw_changelog:
        try:
            parsed.append(ChangelogEntry(**entry))
        except Exception:
            continue
    return AppResponse(
        id=app.id,
        name=app.name,
        display_name=app.display_name,
        url=app.url,
        description=app.description,
        description_zh=app.description_zh,
        category=app.category,
        icon_emoji=app.icon_emoji or "🔗",
        icon_url=app.icon_url,
        owner_team=app.owner_team,
        owner_user_id=app.owner_user_id,
        owner_name=owner_name,
        tags=list(app.tags or []),
        is_public=app.is_public,
        status=app.status,  # type: ignore[arg-type]
        changelog=parsed,
        click_count=app.click_count,
        last_checked_at=app.last_checked_at,
        health_status=app.health_status,  # type: ignore[arg-type]
        created_at=app.created_at,
        updated_at=app.updated_at,
    )


class InternalAppService:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def _owner_name_map(self, user_ids: Iterable[int]) -> dict[int, str]:
        ids = {uid for uid in user_ids if uid}
        if not ids:
            return {}
        rows = (
            await self.db.execute(select(User.id, User.name).where(User.id.in_(ids)))
        ).all()
        return {row.id: row.name for row in rows}

    async def list_apps(
        self,
        *,
        page: int = 1,
        page_size: int = 50,
        q: str | None = None,
        category: str | None = None,
        is_admin: bool = False,
        user_dept_ids: list[int] | None = None,
        view: str = "mine",
        source: str | None = None,
    ) -> tuple[list[AppResponse], int]:
        stmt = select(InternalApp)

        # 默认仅展示 published;管理员可以看到 archived
        if not is_admin:
            stmt = stmt.where(InternalApp.status == "published")

        # 部门可见性 + source 联合过滤(v2 语义)。
        # 注意:apps 没有 source 字段,filter_apps_by_user_depts 在 source=third_party 时返回空。
        stmt = filter_apps_by_user_depts(stmt, user_dept_ids or [], view, source)

        if category:
            if category == "其他":
                stmt = stmt.where((InternalApp.category == category) | (InternalApp.category.is_(None)))
            else:
                stmt = stmt.where(InternalApp.category == category)

        if q:
            pattern = f"%{q}%"
            cond = (
                InternalApp.display_name.ilike(pattern)
                | InternalApp.name.ilike(pattern)
                | InternalApp.description.ilike(pattern)
            )
            stmt = stmt.where(cond)

        count_stmt = select(func.count()).select_from(stmt.subquery())
        total = (await self.db.execute(count_stmt)).scalar() or 0

        stmt = (
            stmt.order_by(desc(InternalApp.click_count), desc(InternalApp.updated_at))
            .limit(page_size)
            .offset((page - 1) * page_size)
        )
        rows = (await self.db.execute(stmt)).scalars().all()
        owner_names = await self._owner_name_map(r.owner_user_id for r in rows)
        items = [_to_response(a, owner_names.get(a.owner_user_id or 0)) for a in rows]
        # 批量回填 visible_dept_ids
        if items:
            dept_map = await get_apps_dept_ids_map(self.db, [it.id for it in items])
            for it in items:
                it.visible_dept_ids = dept_map.get(it.id, [])
        return items, total

    async def get_by_name(self, name: str, *, is_admin: bool = False,
                          user_dept_ids: list[int] | None = None,
                          view: str = "mine") -> AppResponse | None:
        # 详情页保持"直链可达"原则: 任何登录用户拿到链接都能打开,
        # 不论部门可见范围。只按 status 过滤(非 admin 只能看 published)。
        stmt = select(InternalApp).where(InternalApp.name == name)
        if not is_admin:
            stmt = stmt.where(InternalApp.status == "published")
        app = (await self.db.execute(stmt)).scalar_one_or_none()
        if app is None:
            return None
        owner = (
            await self._owner_name_map([app.owner_user_id]) if app.owner_user_id else {}
        )
        resp = _to_response(app, owner.get(app.owner_user_id or 0))
        resp.visible_dept_ids = await get_app_dept_ids(self.db, app.id)
        return resp

    async def get_by_id(self, app_id: int) -> InternalApp | None:
        return (
            await self.db.execute(select(InternalApp).where(InternalApp.id == app_id))
        ).scalar_one_or_none()

    async def admin_create(
        self, *, author_id: int, body: AppCreateRequest
    ) -> AppResponse:
        existing = (
            await self.db.execute(select(InternalApp).where(InternalApp.name == body.name))
        ).scalar_one_or_none()
        if existing is not None:
            raise ValueError(f"App '{body.name}' already exists")

        author_name = await self._owner_name_map([author_id])
        changelog: list[dict] = []
        if body.changelog_note:
            changelog.append(
                {
                    "at": datetime.now(timezone.utc).isoformat(),
                    "by": author_name.get(author_id),
                    "note": body.changelog_note,
                }
            )

        app = InternalApp(
            name=body.name,
            display_name=body.display_name,
            url=body.url,
            description=body.description,
            description_zh=body.description_zh,
            category=normalize_category(body.category) if body.category else None,
            icon_emoji=body.icon_emoji or "🔗",
            icon_url=body.icon_url,
            owner_team=body.owner_team,
            owner_user_id=author_id,
            tags=body.tags or [],
            is_public=body.is_public,
            status=body.status,
            changelog=changelog,
        )
        self.db.add(app)
        await self.db.flush()
        await set_app_dept_scope(self.db, app, body.visible_dept_ids)
        await self.db.commit()
        await self.db.refresh(app)
        resp = _to_response(app, author_name.get(author_id))
        resp.visible_dept_ids = await get_app_dept_ids(self.db, app.id)
        return resp

    async def admin_update(
        self, *, app_id: int, body: AppUpdateRequest, editor_id: int
    ) -> AppResponse:
        app = await self.get_by_id(app_id)
        if app is None:
            raise ValueError(f"App {app_id} not found")

        editor_names = await self._owner_name_map([editor_id])
        data = body.model_dump(exclude_unset=True)
        note = data.pop("changelog_note", None)
        dept_ids_change = data.pop("visible_dept_ids", None)

        for field, value in data.items():
            if field == "category" and value is not None:
                value = normalize_category(value)
            setattr(app, field, value)

        if note:
            entries = list(app.changelog or [])
            entries.append(
                {
                    "at": datetime.now(timezone.utc).isoformat(),
                    "by": editor_names.get(editor_id),
                    "note": note,
                }
            )
            app.changelog = entries

        if dept_ids_change is not None:
            await set_app_dept_scope(self.db, app, dept_ids_change)

        await self.db.commit()
        await self.db.refresh(app)
        owner_names = await self._owner_name_map([app.owner_user_id])
        resp = _to_response(app, owner_names.get(app.owner_user_id or 0))
        resp.visible_dept_ids = await get_app_dept_ids(self.db, app.id)
        return resp

    async def admin_delete(self, *, app_id: int) -> None:
        app = await self.get_by_id(app_id)
        if app is None:
            raise ValueError(f"App {app_id} not found")
        await self.db.delete(app)
        await self.db.commit()

"""User search + me settings + departments lookup endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.middleware.auth import get_current_user
from app.models.department import Department
from app.models.user import User
from app.services.visibility_service import list_active_departments


router = APIRouter(tags=["users"])


# ─── Schemas ───────────────────────────────────────────────────

class UserSearchResult(BaseModel):
    id: int
    open_id: str
    name: str
    avatar_url: str | None = None


class NotifySettings(BaseModel):
    notify_comment: bool
    notify_reply_me: bool
    notify_mentioned: bool


class NotifySettingsPatch(BaseModel):
    notify_comment: bool | None = None
    notify_reply_me: bool | None = None
    notify_mentioned: bool | None = None


class DepartmentNode(BaseModel):
    """级联部门选择器使用的扁平节点 (前端自行根据 parent_id 构造级联)。"""
    id: int
    name: str
    level: int
    parent_id: int | None = None
    feishu_dept_id: str


# ─── Endpoints ─────────────────────────────────────────────────

@router.get("/api/users/search", response_model=list[UserSearchResult])
async def search_users(
    q: str = Query("", description="模糊搜 name/en_name/email"),
    limit: int = Query(8, ge=1, le=20),
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """评论 @ 提及用 — 只返已登录过 hub 的活跃用户(active + 有 open_id)。"""
    qstr = (q or "").strip()
    base = select(User).where(
        User.status == "active",
        User.feishu_open_id.is_not(None),
    )
    if qstr:
        like = f"%{qstr}%"
        base = base.where(or_(
            User.name.ilike(like),
            User.en_name.ilike(like),
            User.email.ilike(like),
        ))
    base = base.order_by(User.name).limit(limit)
    rows = (await db.execute(base)).scalars().all()
    return [
        UserSearchResult(id=u.id, open_id=u.feishu_open_id, name=u.name, avatar_url=u.avatar_url)
        for u in rows
    ]


@router.get("/api/me/settings/notify", response_model=NotifySettings)
async def get_my_notify(
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    u = (await db.execute(select(User).where(User.id == current_user["sub"]))).scalar_one_or_none()
    if not u:
        raise HTTPException(status_code=404, detail="User not found")
    return NotifySettings(
        notify_comment=u.notify_comment,
        notify_reply_me=u.notify_reply_me,
        notify_mentioned=u.notify_mentioned,
    )


@router.patch("/api/me/settings/notify", response_model=NotifySettings)
async def patch_my_notify(
    body: NotifySettingsPatch,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    u = (await db.execute(select(User).where(User.id == current_user["sub"]))).scalar_one_or_none()
    if not u:
        raise HTTPException(status_code=404, detail="User not found")

    if body.notify_comment is not None:
        u.notify_comment = body.notify_comment
    if body.notify_reply_me is not None:
        u.notify_reply_me = body.notify_reply_me
    if body.notify_mentioned is not None:
        u.notify_mentioned = body.notify_mentioned
    await db.commit()
    await db.refresh(u)
    return NotifySettings(
        notify_comment=u.notify_comment,
        notify_reply_me=u.notify_reply_me,
        notify_mentioned=u.notify_mentioned,
    )


@router.get("/api/departments", response_model=list[DepartmentNode])
async def list_departments(
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """级联部门选择器使用 — 任意已登录用户可读,返回 level<=2 的活跃部门列表。"""
    depts = await list_active_departments(db)
    return [
        DepartmentNode(
            id=d.id,
            name=d.name,
            level=d.level,
            parent_id=d.parent_id,
            feishu_dept_id=d.feishu_dept_id,
        )
        for d in depts
    ]


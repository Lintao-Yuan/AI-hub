"""Comment endpoints — works for skill / mcp / plugin via the unified resources table."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import and_, asc, desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.middleware.auth import get_current_user, get_optional_user
from app.models.comment import ResourceComment
from app.models.resource import Resource
from app.models.user import User
from app.services.comment_service import (
    create_comment,
    delete_comment,
    edit_comment,
)


router = APIRouter(tags=["comments"])


# ─── Schemas ───────────────────────────────────────────────────

class CommentAuthor(BaseModel):
    id: int
    name: str
    avatar_url: str | None = None


class CommentOut(BaseModel):
    id: int
    resource_id: int
    content: str  # 已删除评论返回 ""
    parent_id: int | None
    root_id: int | None
    reply_to_user_id: int | None
    reply_to_user_name: str | None = None
    author: CommentAuthor | None  # 已删除评论 author=None,前端显示「该评论已删除」
    created_at: datetime
    edited_at: datetime | None
    is_deleted: bool
    can_edit: bool = False  # 当前用户是否能编辑(2 分钟内 + 自己)
    can_delete: bool = False
    reply_count: int = 0  # 仅顶层评论填


class CommentListResponse(BaseModel):
    items: list[CommentOut]
    total: int  # 顶层评论总数(已删的也算,前端显示占位)
    page: int
    page_size: int


class CreateCommentRequest(BaseModel):
    content: str = Field(..., min_length=1, max_length=2000)  # 实际限 500,留余地给 @ 标签
    parent_id: int | None = None


class EditCommentRequest(BaseModel):
    content: str = Field(..., min_length=1, max_length=2000)


# ─── Helpers ───────────────────────────────────────────────────

_TYPE_MAP = {"skill": "skill", "mcp": "mcp", "plugin": "plugin"}


async def _get_resource(db: AsyncSession, type_: str, name: str) -> Resource:
    if type_ not in _TYPE_MAP:
        raise HTTPException(status_code=404, detail=f"Unknown resource type '{type_}'")
    res = (
        await db.execute(
            select(Resource).where(Resource.name == name, Resource.type == _TYPE_MAP[type_])
        )
    ).scalar_one_or_none()
    if not res:
        raise HTTPException(status_code=404, detail=f"{type_} '{name}' not found")
    return res


def _is_admin(user: dict | None) -> bool:
    return bool(user and user.get("role") in ("admin", "super_admin"))


def _can_edit_or_delete(user: dict | None, comment: ResourceComment) -> bool:
    if user is None:
        return False
    if _is_admin(user):
        return True
    if comment.user_id != user.get("sub"):
        return False
    if comment.deleted_at is not None:
        return False
    from app.services.comment_service import EDIT_WINDOW_MIN
    from datetime import timedelta, timezone
    age = datetime.now(timezone.utc) - comment.created_at.replace(tzinfo=timezone.utc)
    return age <= timedelta(minutes=EDIT_WINDOW_MIN)


async def _serialize(
    db: AsyncSession,
    comments: list[ResourceComment],
    *,
    current_user: dict | None,
    reply_count_map: dict[int, int] | None = None,
) -> list[CommentOut]:
    if not comments:
        return []
    user_ids = set()
    for c in comments:
        if c.user_id:
            user_ids.add(c.user_id)
        if c.reply_to_user_id:
            user_ids.add(c.reply_to_user_id)

    name_map: dict[int, dict] = {}
    if user_ids:
        rows = (
            await db.execute(select(User).where(User.id.in_(user_ids)))
        ).scalars().all()
        name_map = {u.id: {"id": u.id, "name": u.name, "avatar_url": u.avatar_url} for u in rows}

    out: list[CommentOut] = []
    for c in comments:
        is_deleted = c.deleted_at is not None
        # 已删除评论:仍然带 author 信息,前端展示「张三 的评论已删除」
        author = None
        if c.user_id in name_map:
            author = CommentAuthor(**name_map[c.user_id])
        reply_to_name = None
        if c.reply_to_user_id and c.reply_to_user_id in name_map:
            reply_to_name = name_map[c.reply_to_user_id]["name"]

        can_modify = _can_edit_or_delete(current_user, c)
        out.append(CommentOut(
            id=c.id,
            resource_id=c.resource_id,
            content="" if is_deleted else c.content,
            parent_id=c.parent_id,
            root_id=c.root_id,
            reply_to_user_id=c.reply_to_user_id,
            reply_to_user_name=reply_to_name,
            author=author,
            created_at=c.created_at,
            edited_at=c.edited_at,
            is_deleted=is_deleted,
            can_edit=can_modify and not is_deleted,
            can_delete=can_modify,
            reply_count=(reply_count_map or {}).get(c.id, 0),
        ))
    return out


# ─── Endpoints ─────────────────────────────────────────────────

@router.get("/api/{type_}/{name}/comments", response_model=CommentListResponse)
async def list_comments(
    type_: str,
    name: str,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    current_user: dict | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    """返回顶层评论(分页)+ 每条顶层评论的回复数。回复列表走 /api/comments/{id}/replies。"""
    res = await _get_resource(db, type_, name)

    # 顶层 = parent_id IS NULL
    total = (
        await db.execute(
            select(func.count(ResourceComment.id)).where(
                ResourceComment.resource_id == res.id,
                ResourceComment.parent_id.is_(None),
            )
        )
    ).scalar() or 0

    rows = (
        await db.execute(
            select(ResourceComment)
            .where(
                ResourceComment.resource_id == res.id,
                ResourceComment.parent_id.is_(None),
            )
            .order_by(desc(ResourceComment.created_at))
            .limit(page_size)
            .offset((page - 1) * page_size)
        )
    ).scalars().all()

    # 各楼回复数(同 root_id 的非顶层评论 + 未删除)
    reply_count_map: dict[int, int] = {}
    if rows:
        root_ids = [c.id for c in rows]
        cnt_rows = (
            await db.execute(
                select(ResourceComment.root_id, func.count(ResourceComment.id))
                .where(
                    ResourceComment.root_id.in_(root_ids),
                    ResourceComment.parent_id.is_not(None),
                    ResourceComment.deleted_at.is_(None),
                )
                .group_by(ResourceComment.root_id)
            )
        ).all()
        reply_count_map = {row[0]: row[1] for row in cnt_rows}

    items = await _serialize(db, rows, current_user=current_user, reply_count_map=reply_count_map)
    return CommentListResponse(items=items, total=total, page=page, page_size=page_size)


@router.get("/api/comments/{comment_id}/replies", response_model=CommentListResponse)
async def list_replies(
    comment_id: int,
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    current_user: dict | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    """展开某楼下面的所有回复 — 同 root_id 且 parent_id 不为空,时间正序。"""
    top = (
        await db.execute(select(ResourceComment).where(ResourceComment.id == comment_id))
    ).scalar_one_or_none()
    if not top:
        raise HTTPException(status_code=404, detail="Comment not found")

    root_id = top.root_id or top.id
    total = (
        await db.execute(
            select(func.count(ResourceComment.id)).where(
                ResourceComment.root_id == root_id,
                ResourceComment.parent_id.is_not(None),
            )
        )
    ).scalar() or 0

    rows = (
        await db.execute(
            select(ResourceComment)
            .where(
                ResourceComment.root_id == root_id,
                ResourceComment.parent_id.is_not(None),
            )
            .order_by(asc(ResourceComment.created_at))
            .limit(page_size)
            .offset((page - 1) * page_size)
        )
    ).scalars().all()

    items = await _serialize(db, rows, current_user=current_user)
    return CommentListResponse(items=items, total=total, page=page, page_size=page_size)


@router.post("/api/{type_}/{name}/comments", response_model=CommentOut, status_code=201)
async def post_comment(
    type_: str,
    name: str,
    body: CreateCommentRequest,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await _get_resource(db, type_, name)
    user = (
        await db.execute(select(User).where(User.id == current_user["sub"]))
    ).scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=401, detail="User not found")

    comment = await create_comment(
        db,
        resource=res,
        user=user,
        content=body.content,
        parent_id=body.parent_id,
    )
    items = await _serialize(db, [comment], current_user=current_user)
    return items[0]


@router.patch("/api/comments/{comment_id}", response_model=CommentOut)
async def patch_comment(
    comment_id: int,
    body: EditCommentRequest,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    comment = (
        await db.execute(select(ResourceComment).where(ResourceComment.id == comment_id))
    ).scalar_one_or_none()
    if not comment:
        raise HTTPException(status_code=404, detail="Comment not found")
    updated = await edit_comment(
        db,
        comment=comment,
        new_content=body.content,
        user_id=current_user["sub"],
        is_admin=_is_admin(current_user),
    )
    items = await _serialize(db, [updated], current_user=current_user)
    return items[0]


@router.delete("/api/comments/{comment_id}", status_code=204)
async def remove_comment(
    comment_id: int,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    comment = (
        await db.execute(select(ResourceComment).where(ResourceComment.id == comment_id))
    ).scalar_one_or_none()
    if not comment:
        raise HTTPException(status_code=404, detail="Comment not found")
    await delete_comment(
        db,
        comment=comment,
        user_id=current_user["sub"],
        is_admin=_is_admin(current_user),
    )
    return None

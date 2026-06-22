"""App comments — same楼中楼 structure as resource comments, but on InternalAppComment table.

Endpoints (parallel to /api/{type}/{name}/comments + /api/comments/{id}):
- GET    /api/apps/{name}/comments          顶层评论列表
- POST   /api/apps/{name}/comments          发评论
- GET    /api/app-comments/{id}/replies     某楼回复
- PATCH  /api/app-comments/{id}             编辑
- DELETE /api/app-comments/{id}             删除
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import asc, desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.middleware.auth import get_current_user, get_optional_user
from app.models.internal_app import InternalApp, InternalAppComment
from app.models.user import User
from app.services.comment_service import (
    parse_mentions,
    sanitize_content,
    _dispatch_notifications,
)


router = APIRouter(tags=["app-comments"])


EDIT_WINDOW_MIN = 2  # 与 resource_comments 保持一致


# ─── Schemas ───────────────────────────────────────────────────


class CommentAuthor(BaseModel):
    id: int
    name: str
    avatar_url: str | None = None


class CommentOut(BaseModel):
    id: int
    resource_id: int  # 这里复用字段名 resource_id = app_id 以便前端组件共用
    content: str
    parent_id: int | None
    root_id: int | None
    reply_to_user_id: int | None
    reply_to_user_name: str | None = None
    author: CommentAuthor | None
    created_at: datetime
    edited_at: datetime | None
    is_deleted: bool
    can_edit: bool = False
    can_delete: bool = False
    reply_count: int = 0


class CommentListResponse(BaseModel):
    items: list[CommentOut]
    total: int
    page: int
    page_size: int


class CreateCommentRequest(BaseModel):
    content: str = Field(..., min_length=1, max_length=2000)
    parent_id: int | None = None


class EditCommentRequest(BaseModel):
    content: str = Field(..., min_length=1, max_length=2000)


# ─── Helpers ───────────────────────────────────────────────────


def _is_admin(user: dict | None) -> bool:
    return bool(user and user.get("role") in ("admin", "super_admin"))


def _can_modify(user: dict | None, comment: InternalAppComment) -> bool:
    if user is None:
        return False
    if _is_admin(user):
        return True
    if comment.user_id != user.get("sub"):
        return False
    if comment.deleted_at is not None:
        return False
    age = datetime.now(timezone.utc) - comment.created_at.replace(tzinfo=timezone.utc)
    return age <= timedelta(minutes=EDIT_WINDOW_MIN)


async def _get_app(db: AsyncSession, name: str) -> InternalApp:
    row = (
        await db.execute(select(InternalApp).where(InternalApp.name == name))
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail=f"App '{name}' not found")
    return row


async def _serialize(
    db: AsyncSession,
    comments: list[InternalAppComment],
    *,
    current_user: dict | None,
    reply_count_map: dict[int, int] | None = None,
) -> list[CommentOut]:
    if not comments:
        return []
    user_ids: set[int] = set()
    for c in comments:
        if c.user_id:
            user_ids.add(c.user_id)
        if c.reply_to_user_id:
            user_ids.add(c.reply_to_user_id)

    name_map: dict[int, dict[str, Any]] = {}
    if user_ids:
        rows = (
            await db.execute(select(User).where(User.id.in_(user_ids)))
        ).scalars().all()
        name_map = {
            u.id: {"id": u.id, "name": u.name, "avatar_url": u.avatar_url} for u in rows
        }

    out: list[CommentOut] = []
    for c in comments:
        is_deleted = c.deleted_at is not None
        author = CommentAuthor(**name_map[c.user_id]) if c.user_id in name_map else None
        reply_to_name = None
        if c.reply_to_user_id and c.reply_to_user_id in name_map:
            reply_to_name = name_map[c.reply_to_user_id]["name"]
        can_mod = _can_modify(current_user, c)
        out.append(
            CommentOut(
                id=c.id,
                resource_id=c.app_id,
                content="" if is_deleted else c.content,
                parent_id=c.parent_id,
                root_id=c.root_id,
                reply_to_user_id=c.reply_to_user_id,
                reply_to_user_name=reply_to_name,
                author=author,
                created_at=c.created_at,
                edited_at=c.edited_at,
                is_deleted=is_deleted,
                can_edit=can_mod and not is_deleted,
                can_delete=can_mod,
                reply_count=(reply_count_map or {}).get(c.id, 0),
            )
        )
    return out


# ─── Endpoints ─────────────────────────────────────────────────


@router.get("/api/apps/{name}/comments", response_model=CommentListResponse)
async def list_comments(
    name: str,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    current_user: dict | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    app = await _get_app(db, name)

    total = (
        await db.execute(
            select(func.count(InternalAppComment.id)).where(
                InternalAppComment.app_id == app.id,
                InternalAppComment.parent_id.is_(None),
            )
        )
    ).scalar() or 0

    rows = (
        await db.execute(
            select(InternalAppComment)
            .where(
                InternalAppComment.app_id == app.id,
                InternalAppComment.parent_id.is_(None),
            )
            .order_by(desc(InternalAppComment.created_at))
            .limit(page_size)
            .offset((page - 1) * page_size)
        )
    ).scalars().all()

    reply_count_map: dict[int, int] = {}
    if rows:
        root_ids = [c.id for c in rows]
        cnt_rows = (
            await db.execute(
                select(InternalAppComment.root_id, func.count(InternalAppComment.id))
                .where(
                    InternalAppComment.root_id.in_(root_ids),
                    InternalAppComment.parent_id.is_not(None),
                    InternalAppComment.deleted_at.is_(None),
                )
                .group_by(InternalAppComment.root_id)
            )
        ).all()
        reply_count_map = {row[0]: row[1] for row in cnt_rows}

    items = await _serialize(
        db, rows, current_user=current_user, reply_count_map=reply_count_map
    )
    return CommentListResponse(items=items, total=total, page=page, page_size=page_size)


@router.get("/api/app-comments/{comment_id}/replies", response_model=CommentListResponse)
async def list_replies(
    comment_id: int,
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    current_user: dict | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    top = (
        await db.execute(
            select(InternalAppComment).where(InternalAppComment.id == comment_id)
        )
    ).scalar_one_or_none()
    if not top:
        raise HTTPException(status_code=404, detail="Comment not found")

    root_id = top.root_id or top.id
    total = (
        await db.execute(
            select(func.count(InternalAppComment.id)).where(
                InternalAppComment.root_id == root_id,
                InternalAppComment.parent_id.is_not(None),
            )
        )
    ).scalar() or 0

    rows = (
        await db.execute(
            select(InternalAppComment)
            .where(
                InternalAppComment.root_id == root_id,
                InternalAppComment.parent_id.is_not(None),
            )
            .order_by(asc(InternalAppComment.created_at))
            .limit(page_size)
            .offset((page - 1) * page_size)
        )
    ).scalars().all()

    items = await _serialize(db, rows, current_user=current_user)
    return CommentListResponse(items=items, total=total, page=page, page_size=page_size)


@router.post("/api/apps/{name}/comments", response_model=CommentOut, status_code=201)
async def post_comment(
    name: str,
    body: CreateCommentRequest,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    app = await _get_app(db, name)
    cleaned = sanitize_content(body.content)

    parent: InternalAppComment | None = None
    root_id: int | None = None
    reply_to_user_id: int | None = None
    if body.parent_id is not None:
        parent = (
            await db.execute(
                select(InternalAppComment).where(InternalAppComment.id == body.parent_id)
            )
        ).scalar_one_or_none()
        if parent is None or parent.app_id != app.id:
            raise HTTPException(status_code=400, detail="Invalid parent comment")
        root_id = parent.root_id or parent.id
        reply_to_user_id = parent.user_id

    mentioned = parse_mentions(cleaned)

    comment = InternalAppComment(
        app_id=app.id,
        user_id=current_user["sub"],
        content=cleaned,
        parent_id=body.parent_id,
        root_id=root_id,
        reply_to_user_id=reply_to_user_id,
        mentioned_open_ids=mentioned or None,
    )
    db.add(comment)
    await db.flush()
    if comment.root_id is None:
        comment.root_id = comment.id
    await db.commit()
    await db.refresh(comment)

    # 飞书通知 — 复用 resource 评论的派发器,resource_type="app" 让卡片链接走 /apps/{name}
    commenter = (
        await db.execute(select(User).where(User.id == current_user["sub"]))
    ).scalar_one_or_none()
    asyncio.create_task(_dispatch_notifications(
        comment_id=comment.id,
        resource_id=app.id,
        resource_type="app",
        resource_name=app.name,
        resource_display_name=app.display_name,
        resource_author_id=app.owner_user_id or 0,
        commenter_id=current_user["sub"],
        commenter_name=commenter.name if commenter else "未知用户",
        content=cleaned,
        reply_to_user_id=reply_to_user_id,
        mentioned_open_ids=mentioned,
    ))

    items = await _serialize(db, [comment], current_user=current_user)
    return items[0]


@router.patch("/api/app-comments/{comment_id}", response_model=CommentOut)
async def patch_comment(
    comment_id: int,
    body: EditCommentRequest,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    comment = (
        await db.execute(
            select(InternalAppComment).where(InternalAppComment.id == comment_id)
        )
    ).scalar_one_or_none()
    if not comment:
        raise HTTPException(status_code=404, detail="Comment not found")
    if not _can_modify(current_user, comment):
        raise HTTPException(status_code=403, detail="Cannot edit this comment")
    comment.content = body.content
    comment.edited_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(comment)
    items = await _serialize(db, [comment], current_user=current_user)
    return items[0]


@router.delete("/api/app-comments/{comment_id}", status_code=204)
async def remove_comment(
    comment_id: int,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    comment = (
        await db.execute(
            select(InternalAppComment).where(InternalAppComment.id == comment_id)
        )
    ).scalar_one_or_none()
    if not comment:
        raise HTTPException(status_code=404, detail="Comment not found")
    if not _can_modify(current_user, comment):
        raise HTTPException(status_code=403, detail="Cannot delete this comment")
    comment.deleted_at = datetime.now(timezone.utc)
    await db.commit()
    return None

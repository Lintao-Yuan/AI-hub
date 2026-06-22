"""Comment service — CRUD + rate-limit + Markdown sanitize + Feishu notify dispatch.

精简版决策:
- Rate limit / 重复检测 用 DB 查询(并发安全,多 worker / 重启都不丢)
- 通知**同步**在请求里发,失败 swallow 不阻塞
- 不做合并队列,不做单独 notifications 表
"""

from __future__ import annotations

import asyncio
import hashlib
import logging
import re
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.comment import ResourceComment
from app.models.resource import Resource
from app.models.user import User
from app.services.lark_notify_service import build_comment_card
from app.utils.feishu import feishu_client

logger = logging.getLogger(__name__)

MAX_LEN = 500
RATE_PER_MINUTE = 3
RATE_PER_DAY = 30
DUP_WINDOW_MIN = 5
EDIT_WINDOW_MIN = 2

# 简化 Markdown 白名单:粗体/斜体/链接/换行 + @<at>...</at>
# 拒绝任何 HTML 标签除 <at>;链接走 GFM,不允许 javascript: / data:
_AT_TAG_RE = re.compile(r'@<at\s+id="(ou_[A-Za-z0-9_-]+)"[^>]*>([^<]+)</at>')
_HTML_TAG_RE = re.compile(r"<(?!/?at\b)[^>]*>")  # 任意非 <at> HTML 标签
_DANGEROUS_LINK_RE = re.compile(r"\[[^\]]*\]\((?:javascript|data|vbscript):", re.IGNORECASE)


def sanitize_content(content: str) -> str:
    """长度 + 危险 HTML/链接拦截。返回清洗后的内容,否则抛 422。"""
    if not content or not content.strip():
        raise HTTPException(status_code=422, detail="评论内容不能为空")
    # 长度按 utf-8 字符数
    if len(content) > MAX_LEN:
        raise HTTPException(status_code=422, detail=f"评论最多 {MAX_LEN} 字")
    if _DANGEROUS_LINK_RE.search(content):
        raise HTTPException(status_code=422, detail="不允许 javascript: / data: 链接")
    # 删除任意非 <at> 的 HTML 标签(纯文本剩下)
    cleaned = _HTML_TAG_RE.sub("", content)
    return cleaned.strip()


def parse_mentions(content: str) -> list[str]:
    """从 @<at id="ou_xxx">名字</at> 抽 open_id,去重保序。"""
    seen: list[str] = []
    for oid, _name in _AT_TAG_RE.findall(content or ""):
        if oid not in seen:
            seen.append(oid)
    return seen


def _content_hash(content: str) -> str:
    return hashlib.sha256(content.encode("utf-8")).hexdigest()


async def _check_rate_limit(db: AsyncSession, user_id: int, content: str) -> None:
    """DB 查询的速率限制 + 重复内容检测。撞了就 429/422。"""
    now = datetime.now(timezone.utc)
    one_min_ago = now - timedelta(minutes=1)
    one_day_ago = now - timedelta(days=1)
    dup_window_ago = now - timedelta(minutes=DUP_WINDOW_MIN)

    # 1 分钟限速
    q1 = select(func.count(ResourceComment.id)).where(
        ResourceComment.user_id == user_id,
        ResourceComment.created_at >= one_min_ago,
        ResourceComment.deleted_at.is_(None),
    )
    if (await db.execute(q1)).scalar() >= RATE_PER_MINUTE:
        raise HTTPException(status_code=429, detail=f"冷静一下,1 分钟内最多发 {RATE_PER_MINUTE} 条评论")

    # 24 小时限速
    q2 = select(func.count(ResourceComment.id)).where(
        ResourceComment.user_id == user_id,
        ResourceComment.created_at >= one_day_ago,
        ResourceComment.deleted_at.is_(None),
    )
    if (await db.execute(q2)).scalar() >= RATE_PER_DAY:
        raise HTTPException(status_code=429, detail=f"今天发的太多了,24 小时内最多 {RATE_PER_DAY} 条")

    # 5 分钟内重复内容
    q3 = select(ResourceComment.content).where(
        ResourceComment.user_id == user_id,
        ResourceComment.created_at >= dup_window_ago,
        ResourceComment.deleted_at.is_(None),
    )
    rows = (await db.execute(q3)).scalars().all()
    target = _content_hash(content)
    for c in rows:
        if _content_hash(c) == target:
            raise HTTPException(status_code=422, detail="不要发完全相同的内容")


async def create_comment(
    db: AsyncSession,
    *,
    resource: Resource,
    user: User,
    content: str,
    parent_id: int | None,
) -> ResourceComment:
    cleaned = sanitize_content(content)
    await _check_rate_limit(db, user.id, cleaned)

    # 解析回复链:确定 root_id 和 reply_to_user_id
    root_id: int | None = None
    reply_to_user_id: int | None = None
    if parent_id is not None:
        parent = (
            await db.execute(select(ResourceComment).where(ResourceComment.id == parent_id))
        ).scalar_one_or_none()
        if not parent or parent.deleted_at is not None:
            raise HTTPException(status_code=404, detail="被回复的评论不存在或已删除")
        if parent.resource_id != resource.id:
            raise HTTPException(status_code=400, detail="回复必须在同一资源下")
        root_id = parent.root_id or parent.id
        reply_to_user_id = parent.user_id

    mentioned = parse_mentions(cleaned)

    comment = ResourceComment(
        resource_id=resource.id,
        user_id=user.id,
        content=cleaned,
        parent_id=parent_id,
        root_id=root_id,  # 顶层先 None,INSERT 后回填
        reply_to_user_id=reply_to_user_id,
        mentioned_open_ids=mentioned or None,
    )
    db.add(comment)
    await db.flush()
    if comment.root_id is None:
        comment.root_id = comment.id
    await db.commit()
    await db.refresh(comment)

    # 同步派发飞书通知,失败 swallow,不阻塞返回
    asyncio.create_task(_dispatch_notifications(
        comment_id=comment.id,
        resource_id=resource.id,
        resource_type=resource.type,
        resource_name=resource.name,
        resource_display_name=resource.display_name,
        resource_author_id=resource.author_id,
        commenter_id=user.id,
        commenter_name=user.name,
        content=cleaned,
        reply_to_user_id=reply_to_user_id,
        mentioned_open_ids=mentioned,
    ))
    return comment


async def edit_comment(
    db: AsyncSession,
    *,
    comment: ResourceComment,
    new_content: str,
    user_id: int,
    is_admin: bool,
) -> ResourceComment:
    if comment.user_id != user_id and not is_admin:
        raise HTTPException(status_code=403, detail="只能编辑自己的评论")
    if comment.deleted_at is not None:
        raise HTTPException(status_code=410, detail="该评论已删除")
    # 2 分钟编辑窗口(管理员不受限)
    if not is_admin:
        age = datetime.now(timezone.utc) - comment.created_at.replace(tzinfo=timezone.utc)
        if age > timedelta(minutes=EDIT_WINDOW_MIN):
            raise HTTPException(status_code=403, detail=f"超过 {EDIT_WINDOW_MIN} 分钟编辑窗口,无法修改")

    cleaned = sanitize_content(new_content)
    comment.content = cleaned
    comment.mentioned_open_ids = parse_mentions(cleaned) or None
    comment.edited_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(comment)
    return comment


async def delete_comment(
    db: AsyncSession,
    *,
    comment: ResourceComment,
    user_id: int,
    is_admin: bool,
) -> None:
    if comment.user_id != user_id and not is_admin:
        raise HTTPException(status_code=403, detail="只能删除自己的评论")
    if comment.deleted_at is not None:
        return  # already deleted, idempotent
    if not is_admin:
        age = datetime.now(timezone.utc) - comment.created_at.replace(tzinfo=timezone.utc)
        if age > timedelta(minutes=EDIT_WINDOW_MIN):
            raise HTTPException(status_code=403, detail=f"超过 {EDIT_WINDOW_MIN} 分钟删除窗口,无法删除")

    comment.deleted_at = datetime.now(timezone.utc)
    await db.commit()


# ─────────────────────────────────────────────────────────────────
# 通知派发(同步执行,失败 swallow)
# 决定哪些人收 + 推飞书卡片
# 优先级:mentioned > reply_to_me > comment_on_resource(同一人多触发取最高)
# ─────────────────────────────────────────────────────────────────

async def _dispatch_notifications(
    *,
    comment_id: int,
    resource_id: int,
    resource_type: str,
    resource_name: str,
    resource_display_name: str,
    resource_author_id: int,
    commenter_id: int,
    commenter_name: str,
    content: str,
    reply_to_user_id: int | None,
    mentioned_open_ids: list[str],
) -> None:
    """异步任务,失败只记日志。

    发送策略:
      1) 优先用**评论人本人的 user_access_token**给收件人发(收件人飞书看到的发件人 = 评论人)
      2) 评论人没 token / token 失效 / refresh 失效 → fallback 到 Bot
    """
    from app.database import async_session
    try:
        async with async_session() as db:
            recipients: dict[int, str] = {}  # user_id → notify_type (高优先级覆盖低)

            def add(user_id: int, notify_type: str) -> None:
                if user_id == commenter_id:
                    return
                priority = {"comment_on_resource": 1, "reply_to_me": 2, "mentioned": 3}
                cur = recipients.get(user_id)
                if cur is None or priority[notify_type] > priority[cur]:
                    recipients[user_id] = notify_type

            # 1) @ 提及人(优先级最高)
            if mentioned_open_ids:
                rows = (await db.execute(
                    select(User).where(User.feishu_open_id.in_(mentioned_open_ids))
                )).scalars().all()
                for u in rows:
                    if u.notify_mentioned:
                        add(u.id, "mentioned")

            # 2) 被回复人
            if reply_to_user_id and reply_to_user_id != commenter_id:
                u = (await db.execute(
                    select(User).where(User.id == reply_to_user_id)
                )).scalar_one_or_none()
                if u and u.notify_reply_me:
                    add(u.id, "reply_to_me")

            # 3) 资源作者
            if resource_author_id and resource_author_id != commenter_id:
                u = (await db.execute(
                    select(User).where(User.id == resource_author_id)
                )).scalar_one_or_none()
                if u and u.notify_comment:
                    add(u.id, "comment_on_resource")

            if not recipients:
                logger.info(
                    "comment %s: no notification recipients (commenter %s 可能 @ 了自己 / 自己评论自己的资源)",
                    comment_id, commenter_id,
                )
                return

            # 拉所有收件人 open_id
            users = (await db.execute(
                select(User).where(User.id.in_(recipients.keys()))
            )).scalars().all()

            # 准备评论人的 user_access_token(用于"以评论人身份发"),拿不到就走 Bot
            commenter_token = await _get_fresh_user_token(db, commenter_id)

            for u in users:
                if not u.feishu_open_id:
                    continue
                card = build_comment_card(
                    notify_type=recipients[u.id],
                    resource_type=resource_type,
                    resource_name=resource_name,
                    resource_display_name=resource_display_name or resource_name,
                    commenter_name=commenter_name,
                    content=content,
                    comment_id=comment_id,
                )
                ok = False
                if commenter_token:
                    ok = await feishu_client.send_card_as_user(
                        commenter_token, u.feishu_open_id, card,
                    )
                if not ok:
                    # Fallback: 用 Bot 发(显示发件人 = Skills Hub Bot,但卡片正文里仍清楚标了评论人)
                    await feishu_client.send_card_to_user(u.feishu_open_id, card)
    except Exception as e:
        logger.exception("dispatch_notifications failed for comment_id=%s: %s", comment_id, e)


async def _get_fresh_user_token(db: AsyncSession, user_id: int) -> str | None:
    """拿一个有效的 user_access_token。过期 → 用 refresh_token 续期。

    返回 None 表示该用户没 token / 续期失败 — 调用方应 fallback 到 Bot。
    """
    u = (await db.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if not u or not u.feishu_access_token:
        return None
    # 还有 5 分钟以上有效就直接用
    now = datetime.now(timezone.utc)
    expires = u.feishu_token_expires_at
    if expires:
        # SQLite 取出来的 datetime 可能没带 tz,统一成 utc
        if expires.tzinfo is None:
            expires = expires.replace(tzinfo=timezone.utc)
        if expires > now + timedelta(minutes=5):
            return u.feishu_access_token

    if not u.feishu_refresh_token:
        return None
    try:
        new = await feishu_client.refresh_user_access_token(u.feishu_refresh_token)
    except Exception as e:
        logger.warning("Refresh user token failed for user_id=%s: %s — fallback to bot", user_id, e)
        # 清掉死 token,下次直接走 Bot,避免每次都去飞书撞 401
        u.feishu_access_token = None
        u.feishu_refresh_token = None
        u.feishu_token_expires_at = None
        await db.commit()
        return None
    u.feishu_access_token = new["access_token"]
    u.feishu_refresh_token = new["refresh_token"] or u.feishu_refresh_token
    u.feishu_token_expires_at = now + timedelta(seconds=max(60, new["expires_in"] - 60))
    await db.commit()
    return u.feishu_access_token

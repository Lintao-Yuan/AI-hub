"""Build the Feishu interactive card for a single new comment.

调用方:comment_service 在评论入库后,**同步**给每个收件人发卡片(失败 swallow)。
不做合并/聚合 — 精简版决策,真出现刷屏再加。
"""

from __future__ import annotations

import logging
import re

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models.resource import Resource
from app.models.user import User
from app.utils.feishu import feishu_client

logger = logging.getLogger(__name__)


# 卡片标题 + 正文颜色
_TYPE_HEADER = {
    "comment_on_resource": ("💬 你的资源收到新评论", "blue"),
    "reply_to_me": ("↩️ 有人回复了你的评论", "turquoise"),
    "mentioned": ("📣 有人 @ 了你", "orange"),
}

# 把 content 里的 @<at id="ou_xxx">名字</at> 渲染成飞书卡片可读的 @名字
_AT_TAG_RE = re.compile(r'@<at\s+id="ou_[A-Za-z0-9_-]+"[^>]*>([^<]*)</at>')


def _strip_at_tags(content: str) -> str:
    return _AT_TAG_RE.sub(lambda m: f"@{m.group(1)}", content or "")


def _resource_url(resource_type: str, resource_name: str, comment_id: int | None = None) -> str:
    base = settings.frontend_url.rstrip("/")
    path = {"skill": "skills", "mcp": "mcp", "plugin": "plugins", "app": "apps"}.get(resource_type, "skills")
    url = f"{base}/{path}/{resource_name}"
    if comment_id:
        url += f"#comment-{comment_id}"
    return url


def build_comment_card(
    *,
    notify_type: str,
    resource_type: str,
    resource_name: str,
    resource_display_name: str,
    commenter_name: str,
    content: str,
    comment_id: int,
) -> dict:
    title, header_color = _TYPE_HEADER.get(
        notify_type, ("💬 你的资源收到新评论", "blue")
    )
    body = _strip_at_tags(content)
    snippet = body if len(body) <= 200 else body[:200] + "…"
    url = _resource_url(resource_type, resource_name, comment_id)

    return {
        "config": {"wide_screen_mode": True},
        "header": {
            "template": header_color,
            "title": {"tag": "plain_text", "content": title},
        },
        "elements": [
            {
                "tag": "div",
                "text": {
                    "tag": "lark_md",
                    "content": f"**{resource_display_name}**",
                },
            },
            {
                "tag": "div",
                "text": {
                    "tag": "lark_md",
                    "content": f"**{commenter_name}**:\n{snippet}",
                },
            },
            {"tag": "hr"},
            {
                "tag": "action",
                "actions": [
                    {
                        "tag": "button",
                        "text": {"tag": "plain_text", "content": "查看详情"},
                        "type": "primary",
                        "url": url,
                    }
                ],
            },
        ],
    }


# ── 版本变更通知(rollback / yank / unyank) ───────────────────────────


_ACTION_HEADER = {
    "rollback": ("⏪ 你的 Skill 被回退到旧版本", "orange"),
    "yank":     ("⚠️ 你的 Skill 某个版本被撤回", "red"),
    "unyank":   ("✅ 你的 Skill 撤回已取消", "green"),
}


def build_version_change_card(
    *,
    action: str,
    resource_display_name: str,
    resource_name: str,
    new_version: str,
    actor_name: str,
    reason: str | None,
) -> dict:
    title, color = _ACTION_HEADER.get(action, ("Skill 版本变更", "blue"))
    url = f"{settings.frontend_url.rstrip('/')}/skills/{resource_name}"
    desc = {
        "rollback": f"当前版本已切到 **v{new_version}**",
        "yank":     f"版本 **v{new_version}** 已被撤回(已装该版本的用户不受影响)",
        "unyank":   f"版本 **v{new_version}** 的撤回已被取消",
    }.get(action, f"v{new_version}")

    elements = [
        {"tag": "div", "text": {"tag": "lark_md", "content": f"**{resource_display_name}**"}},
        {"tag": "div", "text": {"tag": "lark_md", "content": desc}},
        {"tag": "div", "text": {"tag": "lark_md", "content": f"操作人:{actor_name}"}},
    ]
    if reason:
        elements.append({"tag": "div", "text": {"tag": "lark_md", "content": f"原因:{reason}"}})
    elements.append({"tag": "hr"})
    elements.append({
        "tag": "action",
        "actions": [{
            "tag": "button",
            "text": {"tag": "plain_text", "content": "查看 Skill"},
            "type": "primary",
            "url": url,
        }],
    })

    return {
        "config": {"wide_screen_mode": True},
        "header": {"template": color, "title": {"tag": "plain_text", "content": title}},
        "elements": elements,
    }


async def notify_skill_version_change(
    db: AsyncSession,
    *,
    skill: Resource,
    action: str,           # rollback / yank / unyank
    new_version: str,
    actor_id: int | None,
    reason: str | None = None,
) -> None:
    """通知 Skill 作者(如果操作人不是作者本人)。Best-effort,任何失败 swallow。

    设计取舍:暂不通知"已安装该 Skill 的所有用户",避免噪声;
    作者收到后可以自行决定要不要在群里广播。
    """
    try:
        # 操作人=作者时不需要给自己发通知
        if actor_id is not None and actor_id == skill.author_id:
            return

        author = (
            await db.execute(select(User).where(User.id == skill.author_id))
        ).scalar_one_or_none()
        if author is None or not author.feishu_open_id:
            logger.info("skip version change notify: author missing or no feishu_open_id")
            return

        actor_name = "管理员"
        if actor_id:
            actor = (
                await db.execute(select(User).where(User.id == actor_id))
            ).scalar_one_or_none()
            if actor:
                actor_name = actor.name

        card = build_version_change_card(
            action=action,
            resource_display_name=skill.display_name or skill.name,
            resource_name=skill.name,
            new_version=new_version,
            actor_name=actor_name,
            reason=reason,
        )
        await feishu_client.send_card_to_user(author.feishu_open_id, card)
    except Exception:
        logger.exception("notify_skill_version_change failed (swallowed)")

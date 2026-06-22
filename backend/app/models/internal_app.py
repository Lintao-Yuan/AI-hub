"""InternalApp — 内网 Web 应用导航(独立表，不挂 polymorphic Resource)。

设计依据：D:\\my文档\\任务\\HCT Hub 内部工具导航 — 设计方案.md (v3)。

为什么独立成表：
- 没有"安装/卸载"语义，install_count → click_count
- 没有 SKILL.md / mcp.json / plugin.json 等规格文件
- 不需要 GitHub 仓库 / 版本号语义
- 字段差异大于共性，与 Resource 共表只会增加 if 分支
"""

from datetime import datetime

from sqlalchemy import (
    Boolean,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    JSON,
    String,
    Text,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class InternalApp(Base):
    __tablename__ = "internal_apps"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(120), unique=True, index=True, nullable=False)
    display_name: Mapped[str] = mapped_column(String(200), nullable=False)
    url: Mapped[str] = mapped_column(String(500), nullable=False)
    description: Mapped[str | None] = mapped_column(String(500))
    description_zh: Mapped[str | None] = mapped_column(Text)
    category: Mapped[str | None] = mapped_column(String(50))
    icon_emoji: Mapped[str] = mapped_column(String(16), default="🔗")
    icon_url: Mapped[str | None] = mapped_column(String(500))
    owner_team: Mapped[str | None] = mapped_column(String(120))
    owner_user_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL")
    )
    tags: Mapped[list | None] = mapped_column(JSON, default=list)
    is_public: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="published", nullable=False)
    # changelog: list of {at: ISO datetime, by: user name, note: str}
    changelog: Mapped[list | None] = mapped_column(JSON, default=list)
    click_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    last_checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    health_status: Mapped[str] = mapped_column(String(16), default="unknown", nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    __table_args__ = (
        Index("idx_apps_status_public", "status", "is_public"),
        Index("idx_apps_category", "category"),
    )


class InternalAppComment(Base):
    """应用评论 — 独立表(因为 ResourceComment 的 FK 指向 resources)。

    复用与 ResourceComment 相同的楼中楼字段结构，便于前端组件直接复用。
    """

    __tablename__ = "internal_app_comments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    app_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("internal_apps.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[int] = mapped_column(Integer, nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    parent_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("internal_app_comments.id", ondelete="CASCADE")
    )
    root_id: Mapped[int | None] = mapped_column(Integer)
    reply_to_user_id: Mapped[int | None] = mapped_column(Integer)
    mentioned_open_ids: Mapped[list | None] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        Index("idx_app_comments_app_root", "app_id", "root_id", "created_at"),
        Index("idx_app_comments_user", "user_id"),
    )

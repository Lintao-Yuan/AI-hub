"""ResourceComment model — 三类资源(skill/mcp/plugin)通用的评论表.

楼中楼模型(B 站):
  - 顶层评论:parent_id=None, root_id=self.id (创建后回填)
  - 任何回复:parent_id=被回复评论 id, root_id=该楼顶层 id
  - UI 上同 root_id 视为一楼,二级以上扁平化展示「回复 @x」
"""

from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Index, Integer, JSON, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class ResourceComment(Base):
    __tablename__ = "resource_comments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    resource_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("resources.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[int] = mapped_column(Integer, nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    # 回复关系
    parent_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("resource_comments.id", ondelete="CASCADE")
    )
    root_id: Mapped[int | None] = mapped_column(Integer)  # 顶层评论 id;创建顶层后回填 self.id
    reply_to_user_id: Mapped[int | None] = mapped_column(Integer)
    # 解析自 content 的 @ 列表
    mentioned_open_ids: Mapped[list | None] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        Index("idx_comments_resource_root", "resource_id", "root_id", "created_at"),
        Index("idx_comments_user", "user_id"),
    )

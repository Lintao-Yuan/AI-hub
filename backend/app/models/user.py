from datetime import datetime

from sqlalchemy import Boolean, DateTime, Index, Integer, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    en_name: Mapped[str | None] = mapped_column(String(100))
    email: Mapped[str | None] = mapped_column(String(200))
    mobile: Mapped[str | None] = mapped_column(String(20))
    feishu_open_id: Mapped[str] = mapped_column(String(100), nullable=False, unique=True)
    feishu_user_id: Mapped[str | None] = mapped_column(String(100))
    feishu_union_id: Mapped[str | None] = mapped_column(String(100))
    department_id: Mapped[int | None] = mapped_column(Integer)
    level1_dept_id: Mapped[int | None] = mapped_column(Integer)
    level2_dept_id: Mapped[int | None] = mapped_column(Integer)
    role: Mapped[str] = mapped_column(String(20), default="user")
    staff_type: Mapped[str | None] = mapped_column(String(50))
    status: Mapped[str] = mapped_column(String(20), default="active")
    avatar_url: Mapped[str | None] = mapped_column(String(500))
    job_title: Mapped[str | None] = mapped_column(String(100))
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # 评论通知偏好,默认全开;关掉后对应类别不再推飞书
    notify_comment: Mapped[bool] = mapped_column(Boolean, default=True, server_default="1")
    notify_reply_me: Mapped[bool] = mapped_column(Boolean, default=True, server_default="1")
    notify_mentioned: Mapped[bool] = mapped_column(Boolean, default=True, server_default="1")
    # OAuth 拿到的 user_access_token + refresh_token,用于"以用户身份发消息"
    # 评论通知优先以评论人本人的身份给收件人发飞书私信,失败 / 无 token 时 fallback 到 Bot
    feishu_access_token: Mapped[str | None] = mapped_column(Text)
    feishu_refresh_token: Mapped[str | None] = mapped_column(Text)
    feishu_token_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    hctctl_ready_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    hctctl_last_reported_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    hctctl_last_report_version: Mapped[str | None] = mapped_column(String(32))
    hctctl_ready_source: Mapped[str | None] = mapped_column(String(32))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    __table_args__ = (
        Index("idx_users_feishu_open_id", "feishu_open_id"),
        Index("idx_users_department_id", "department_id"),
        Index("idx_users_level1_dept_id", "level1_dept_id"),
    )

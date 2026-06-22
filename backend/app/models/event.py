from datetime import datetime

from sqlalchemy import DateTime, Integer, String, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base

# Re-export ResourceEvent under legacy name UsageEvent for backwards compat
from app.models.resource import ResourceEvent, UsageEvent  # noqa: F401


class ThirdPartyCache(Base):
    __tablename__ = "third_party_cache"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    github_owner: Mapped[str] = mapped_column(String(128), nullable=False)
    github_repo: Mapped[str] = mapped_column(String(128), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    content_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    cached_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)

    __table_args__ = (UniqueConstraint("github_owner", "github_repo", name="uq_github_owner_repo"),)

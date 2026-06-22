"""Internal-app schemas — request / response models for /api/apps/*."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, HttpUrl


HealthStatus = Literal["up", "down", "unknown"]
AppStatus = Literal["published", "archived"]


class ChangelogEntry(BaseModel):
    at: datetime
    by: str | None = None
    note: str


class AppResponse(BaseModel):
    id: int
    name: str
    display_name: str
    url: str
    description: str | None = None
    description_zh: str | None = None
    category: str | None = None
    icon_emoji: str = "🔗"
    icon_url: str | None = None
    owner_team: str | None = None
    owner_user_id: int | None = None
    owner_name: str | None = None
    tags: list[str] = []
    is_public: bool = True
    status: AppStatus = "published"
    changelog: list[ChangelogEntry] = []
    click_count: int = 0
    last_checked_at: datetime | None = None
    health_status: HealthStatus = "unknown"
    created_at: datetime
    updated_at: datetime
    visible_dept_ids: list[int] = []


class AppListResponse(BaseModel):
    items: list[AppResponse]
    total: int
    page: int
    page_size: int


class AppCreateRequest(BaseModel):
    """Admin-only — create a new internal app entry."""

    name: str = Field(..., min_length=1, max_length=120, pattern=r"^[a-z0-9][a-z0-9-]*$")
    display_name: str = Field(..., min_length=1, max_length=200)
    url: str = Field(..., min_length=1, max_length=500)
    description: str | None = Field(None, max_length=500)
    description_zh: str | None = None
    category: str | None = None
    icon_emoji: str = "🔗"
    icon_url: str | None = None
    owner_team: str | None = None
    tags: list[str] = []
    is_public: bool = True
    status: AppStatus = "published"
    changelog_note: str | None = Field(
        None, description="本次变更说明,会追加到 changelog 列表"
    )
    visible_dept_ids: list[int] | None = None


class AppUpdateRequest(BaseModel):
    """Admin-only — partial update."""

    display_name: str | None = None
    url: str | None = None
    description: str | None = None
    description_zh: str | None = None
    category: str | None = None
    icon_emoji: str | None = None
    icon_url: str | None = None
    owner_team: str | None = None
    tags: list[str] | None = None
    is_public: bool | None = None
    status: AppStatus | None = None
    changelog_note: str | None = None
    visible_dept_ids: list[int] | None = None

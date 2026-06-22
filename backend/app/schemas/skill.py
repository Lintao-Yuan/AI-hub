from datetime import datetime

from pydantic import BaseModel, Field


class SkillResponse(BaseModel):
    id: int
    name: str
    display_name: str
    description: str | None = None
    description_zh: str | None = None
    author_id: int
    author_name: str | None = None
    github_path: str | None = None
    content_hash: str | None = None
    status: str
    install_count: int
    star_count: int = 0
    download_count: int = 0
    featured: bool = False
    visibility: str = "public"
    icon_url: str | None = None
    review_comment: str | None = None
    github_pr_url: str | None = None
    source: str = "internal"
    github_owner: str | None = None
    github_repo_name: str | None = None
    last_synced_at: datetime | None = None
    created_at: datetime
    updated_at: datetime
    tags: list[str] = []
    category: str | None = None
    files_json: str | None = None
    visible_dept_ids: list[int] = []

    model_config = {"from_attributes": True}


class SkillListResponse(BaseModel):
    items: list[SkillResponse]
    total: int
    page: int
    page_size: int


class SkillCreateRequest(BaseModel):
    name: str
    display_name: str
    description: str | None = None
    description_zh: str | None = Field(None, max_length=300)
    github_path: str | None = None
    tags: list[str] = []
    category: str | None = None
    visible_dept_ids: list[int] | None = None


class SkillUpdateRequest(BaseModel):
    """Admin update — partial fields only. None = unchanged."""
    display_name: str | None = None
    description: str | None = None
    description_zh: str | None = Field(None, max_length=300)
    category: str | None = None
    featured: bool | None = None
    icon_url: str | None = None
    visible_dept_ids: list[int] | None = None
    author_id: int | None = None


class SkillContentResponse(BaseModel):
    name: str
    content: str
    content_hash: str
    files_json: dict[str, str] | None = None
    version: str | None = None  # 当前版本号(由 resources.current_version_id 决定)


class ManifestResponse(BaseModel):
    """name -> content_hash mapping for auto-update."""
    skills: dict[str, str]


class SkillVersionItem(BaseModel):
    id: int
    version: str
    content_hash: str
    git_commit_sha: str | None = None
    changelog: str | None = None
    author_id: int | None = None
    is_yanked: bool = False
    is_current: bool = False
    created_at: datetime | None = None

    model_config = {"from_attributes": True}


class SkillVersionListResponse(BaseModel):
    items: list[SkillVersionItem]
    current_version_id: int | None = None


class RollbackRequest(BaseModel):
    version_id: int
    reason: str | None = None  # 回退原因(可选,用于审计)


class YankRequest(BaseModel):
    version_id: int
    yanked: bool = True
    reason: str | None = None  # yank 原因(可选,用于审计)


class InstallRequest(BaseModel):
    source: str = "cli"  # cli / web
    version: str | None = None


class SkillStatusUpdateRequest(BaseModel):
    status: str  # published / rejected / archived
    reason: str | None = None


class RoleUpdateRequest(BaseModel):
    role: str  # user / admin


class ThirdPartyPreviewRequest(BaseModel):
    github_url: str


class ThirdPartySubmitRequest(BaseModel):
    github_url: str
    tags: list[str] = []
    visibility: str = "public"
    visible_dept_ids: list[int] | None = None


class ThirdPartyPreviewResponse(BaseModel):
    name: str
    description: str
    skill_md_content: str
    files: dict[str, str]
    content_hash: str
    audit_score: int
    audit_risks: list[dict]
    github_owner: str
    github_repo: str
    skill_md_path: str

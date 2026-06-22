"""Plugin schemas — request/response models for /api/plugin/*."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator


SourceType = Literal["github", "url", "local"]
PluginCategory = Literal["研发", "办公", "数据", "集成", "其他"]


class BundledComponent(BaseModel):
    """One component bundled inside a plugin (skill/command/agent/hook/mcp)."""

    kind: str  # 'skill' | 'command' | 'agent' | 'hook' | 'mcp'
    name: str
    description: str | None = None


class PluginSpecData(BaseModel):
    source_type: SourceType
    source_repo: str | None = None
    source_path: str | None = None
    git_sha: str | None = None
    ref: str | None = None
    plugin_version: str | None = None
    plugin_json: dict | None = None
    bundled_components: list[BundledComponent] = []
    category: str | None = None
    note: str | None = None
    homepage_url: str | None = None
    upstream_marketplace_name: str | None = None
    upstream_marketplace_source: str | None = None


class PluginResponse(BaseModel):
    id: int
    name: str
    display_name: str
    description: str | None = None
    author_id: int
    author_name: str | None = None
    icon_url: str | None = None
    status: str
    visibility: str = "public"
    source: str = "internal"
    featured: bool = False
    install_count: int = 0
    star_count: int = 0
    created_at: datetime
    updated_at: datetime
    spec: PluginSpecData
    visible_dept_ids: list[int] = []


class PluginListResponse(BaseModel):
    items: list[PluginResponse]
    total: int
    page: int
    page_size: int


class PluginManifestPlugin(BaseModel):
    """One entry in marketplace.json output."""

    name: str
    description: str | None = None
    author: dict | None = None
    category: str | None = None
    source: dict
    homepage: str | None = None


class PluginManifestResponse(BaseModel):
    """marketplace.json — Claude Code can `add` this URL directly."""

    schema_url: str = Field(default="https://anthropic.com/claude-code/marketplace.schema.json", alias="$schema")
    name: str = "hct-plugins"
    description: str = "HCT internal Claude Code / Cursor plugin marketplace"
    owner: dict = {"name": "HCT Internal", "email": "platform@hct.com"}
    plugins: list[PluginManifestPlugin]

    class Config:
        populate_by_name = True


def _validate_sha(v: str | None) -> str | None:
    if v is None or v == "":
        return None
    if len(v) != 40 or not all(c in "0123456789abcdef" for c in v.lower()):
        raise ValueError("git_sha must be a 40-character hex string")
    return v.lower()


class PluginCreateRequest(BaseModel):
    """Admin-only: create a new plugin entry. SHA pin enforced for github source."""

    name: str
    display_name: str
    description: str | None = None
    icon_url: str | None = None

    source_type: SourceType
    source_repo: str | None = None
    source_path: str | None = None
    git_sha: str | None = None
    ref: str | None = None
    plugin_version: str | None = None
    category: str | None = None
    homepage_url: str | None = None
    note: str | None = None

    visibility: str = "public"
    status: str = "pending_review"
    visible_dept_ids: list[int] | None = None

    @field_validator("git_sha")
    @classmethod
    def check_sha(cls, v):
        return _validate_sha(v)


class PluginUpdateRequest(BaseModel):
    display_name: str | None = None
    description: str | None = None
    icon_url: str | None = None
    source_type: SourceType | None = None
    source_repo: str | None = None
    source_path: str | None = None
    git_sha: str | None = None
    ref: str | None = None
    plugin_version: str | None = None
    category: str | None = None
    homepage_url: str | None = None
    note: str | None = None
    visibility: str | None = None
    status: str | None = None
    featured: bool | None = None
    review_comment: str | None = None
    visible_dept_ids: list[int] | None = None
    author_id: int | None = None

    @field_validator("git_sha")
    @classmethod
    def check_sha(cls, v):
        return _validate_sha(v)


class PluginInstallRequest(BaseModel):
    client: str = Field(..., description="claude-code | cursor | codex")
    source: str = "cli"  # cli | web
    version: str | None = None


class PluginUninstallRequest(BaseModel):
    client: str


# ── GitHub ingest (third-party curation) ────────────────────────────


class GithubUrlBody(BaseModel):
    github_url: str


class ScannedPlugin(BaseModel):
    """One plugin discovered in a GitHub repo by scan-github."""
    name: str
    description: str | None = None
    version: str | None = None
    plugin_json_path: str  # e.g. "plugins/code-review/.claude-plugin/plugin.json"
    dir_path: str          # e.g. "plugins/code-review" — submit time becomes source_path


class PluginScanResponse(BaseModel):
    repo_owner: str
    repo_name: str
    head_sha: str
    plugins: list[ScannedPlugin]


class PreviewGithubBody(BaseModel):
    github_url: str
    plugin_path: str | None = None  # monorepo: dir containing .claude-plugin/


class PluginPreviewResponse(BaseModel):
    name: str
    display_name: str
    description: str | None = None
    author: dict | None = None
    version: str | None = None
    homepage: str | None = None
    plugin_json: dict
    bundled_components: list[BundledComponent]
    git_sha: str
    source_repo: str
    source_path: str | None = None
    upstream_marketplace_name: str | None = None
    upstream_marketplace_source: str | None = None


class SubmitGithubBody(BaseModel):
    github_url: str
    plugin_path: str | None = None
    category: str | None = None
    name_override: str | None = None  # let user rename to avoid collision
    display_name: str | None = None
    description: str | None = None
    visible_dept_ids: list[int] | None = None

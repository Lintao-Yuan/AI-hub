"""MCP server schemas — request / response models for /api/mcp/*."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


ServerType = Literal["stdio", "sse", "http", "openapi"]


class EnvVarSpec(BaseModel):
    """One required env var, surfaced to users in the deploy form."""

    key: str
    label: str
    description: str | None = None
    required: bool = True


class ToolInfo(BaseModel):
    name: str
    description: str | None = None


class McpSpecData(BaseModel):
    """Transport-specific spec extracted from `mcp_specs` row.

    Only the fields relevant to the chosen `server_type` are populated.
    """

    server_type: ServerType
    # stdio
    command: str | None = None
    args: list[str] = []
    # http / sse / openapi
    url: str | None = None
    headers: dict[str, str] = {}
    # surfaced to users in deploy form
    env_required: list[EnvVarSpec] = []
    # generic / display
    npm_package: str | None = None
    homepage_url: str | None = None
    available_tools: list[ToolInfo] = []
    note: str | None = None
    category: str | None = None


class McpResponse(BaseModel):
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
    spec: McpSpecData
    visible_dept_ids: list[int] = []


class McpListResponse(BaseModel):
    items: list[McpResponse]
    total: int
    page: int
    page_size: int


class McpManifestResponse(BaseModel):
    """name -> spec_hash mapping for CLI auto-update parity with skills."""

    mcps: dict[str, str]


class McpCreateRequest(BaseModel):
    """Admin-only: create a new MCP entry."""

    name: str
    display_name: str
    description: str | None = None
    icon_url: str | None = None
    server_type: ServerType
    # stdio
    command: str | None = None
    args: list[str] = []
    # http / sse / openapi
    url: str | None = None
    headers: dict[str, str] = {}
    # generic
    env_required: list[EnvVarSpec] = []
    env_default: dict[str, str] = {}
    npm_package: str | None = None
    homepage_url: str | None = None
    available_tools: list[ToolInfo] = []
    note: str | None = None
    category: str | None = None
    visibility: str = "public"
    status: str = "published"
    visible_dept_ids: list[int] | None = None


class McpUpdateRequest(BaseModel):
    """Admin-only: partial update."""

    name: str | None = None
    display_name: str | None = None
    description: str | None = None
    icon_url: str | None = None
    server_type: ServerType | None = None
    command: str | None = None
    args: list[str] | None = None
    url: str | None = None
    headers: dict[str, str] | None = None
    env_required: list[EnvVarSpec] | None = None
    env_default: dict[str, str] | None = None
    npm_package: str | None = None
    homepage_url: str | None = None
    available_tools: list[ToolInfo] | None = None
    note: str | None = None
    category: str | None = None
    visibility: str | None = None
    status: str | None = None
    featured: bool | None = None
    review_comment: str | None = None
    visible_dept_ids: list[int] | None = None
    author_id: int | None = None


class McpInstallRequest(BaseModel):
    """CLI/web reports an install. Bumps install_count if first time."""

    client: str = Field(..., description="claude-code | cursor | windsurf | vscode")
    source: str = "cli"  # cli | web
    version: str | None = None


class McpUninstallRequest(BaseModel):
    client: str

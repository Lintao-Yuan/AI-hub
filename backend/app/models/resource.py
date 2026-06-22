"""Unified resource models — Resource is the polymorphic base, Skill/Mcp inherit via joined tables.

Skill stores skill-specific fields in `skill_specs` (joined to `resources` via resource_id PK).
Mcp stores mcp-specific fields in `mcp_specs` (same pattern).

This unifies the data layer so cross-resource analytics, admin UI, and Plugin extensions
all work off the same `resources` table.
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
    UniqueConstraint,
    func,
)
from sqlalchemy.ext.hybrid import hybrid_property
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class Resource(Base):
    """Polymorphic base for all resources (skill/mcp/plugin)."""

    __tablename__ = "resources"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    type: Mapped[str] = mapped_column(String(16), nullable=False)
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    display_name: Mapped[str] = mapped_column(String(256), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    author_id: Mapped[int] = mapped_column(Integer, nullable=False)
    icon_url: Mapped[str | None] = mapped_column(String(500))
    status: Mapped[str] = mapped_column(String(32), default="draft")
    visibility: Mapped[str] = mapped_column(String(20), default="public")
    source: Mapped[str] = mapped_column(String(20), default="internal")
    featured: Mapped[bool] = mapped_column(Boolean, default=False)
    install_count: Mapped[int] = mapped_column(Integer, default=0)
    star_count: Mapped[int] = mapped_column(Integer, default=0)
    download_count: Mapped[int] = mapped_column(Integer, default=0)
    review_comment: Mapped[str | None] = mapped_column(Text)
    github_pr_url: Mapped[str | None] = mapped_column(String(500))
    current_version_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey(
            "resource_versions.id",
            ondelete="SET NULL",
            use_alter=True,  # 打破 Resource <-> ResourceVersion 的 FK 循环
            name="fk_resources_current_version_id",
        ),
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    __mapper_args__ = {
        "polymorphic_on": "type",
        "polymorphic_identity": "resource",
    }

    __table_args__ = (
        UniqueConstraint("type", "name", name="uq_resource_type_name"),
        Index("idx_resources_type", "type"),
        Index("idx_resources_status", "status"),
        Index("idx_resources_author_id", "author_id"),
        Index("idx_resources_source", "source"),
        Index("idx_resources_current_version_id", "current_version_id"),
    )


class Skill(Resource):
    """skill resource — fields in skill_specs joined to resources via resource_id PK."""

    __tablename__ = "skill_specs"

    # joined-table inheritance: this column is both the PK of skill_specs and the FK to resources.id
    id: Mapped[int] = mapped_column("resource_id", Integer, ForeignKey("resources.id"), primary_key=True)

    github_path: Mapped[str | None] = mapped_column(String(512))
    github_owner: Mapped[str | None] = mapped_column(String(128))
    github_repo_name: Mapped[str | None] = mapped_column(String(128))
    github_skill_path: Mapped[str | None] = mapped_column(String(512))
    content_hash: Mapped[str | None] = mapped_column(String(64))
    files_json: Mapped[str | None] = mapped_column(Text)
    last_synced_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    category: Mapped[str | None] = mapped_column(String(32))
    # 发布人/管理员手填的中文描述。Resource.description 通常是 SKILL.md frontmatter 抽出的英文,
    # 对非技术用户不友好。展示时优先 description_zh,空则 fallback description。
    description_zh: Mapped[str | None] = mapped_column(Text)

    __mapper_args__ = {"polymorphic_identity": "skill"}


class Mcp(Resource):
    """mcp resource — single-table inheritance (no own columns on resources).

    The actual mcp-specific spec lives in mcp_specs; the mcp router queries it
    via explicit JOIN. Mcp class exists here mainly so that SQLAlchemy can load
    `select(Resource)` rows where type='mcp' without a polymorphic_identity error.
    """

    __mapper_args__ = {"polymorphic_identity": "mcp"}


class Plugin(Resource):
    """plugin resource — single-table inheritance, spec lives in plugin_specs.

    Same pattern as Mcp: PluginSpec is queried via explicit JOIN by the service layer.
    """

    __mapper_args__ = {"polymorphic_identity": "plugin"}


class McpSpec(Base):
    """mcp_specs as a plain table (NOT polymorphic) — mcp router accesses it directly via JOIN."""

    __tablename__ = "mcp_specs"

    resource_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("resources.id", ondelete="CASCADE"), primary_key=True
    )
    server_type: Mapped[str] = mapped_column(String(16), nullable=False)
    command: Mapped[str | None] = mapped_column(String(256))
    args_json: Mapped[str | None] = mapped_column(Text)
    env_required_json: Mapped[str | None] = mapped_column(Text)
    env_default_json: Mapped[str | None] = mapped_column(Text)
    url: Mapped[str | None] = mapped_column(String(500))
    headers_json: Mapped[str | None] = mapped_column(Text)
    npm_package: Mapped[str | None] = mapped_column(String(256))
    homepage_url: Mapped[str | None] = mapped_column(String(500))
    available_tools_json: Mapped[str | None] = mapped_column(Text)
    note: Mapped[str | None] = mapped_column(Text)
    category: Mapped[str | None] = mapped_column(String(32))


class PluginSpec(Base):
    """plugin_specs as a plain table — plugin router accesses it directly via JOIN."""

    __tablename__ = "plugin_specs"

    resource_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("resources.id", ondelete="CASCADE"), primary_key=True
    )
    source_type: Mapped[str] = mapped_column(String(16), nullable=False)  # 'github' | 'url' | 'local'
    source_repo: Mapped[str | None] = mapped_column(String(256))
    source_path: Mapped[str | None] = mapped_column(String(512))
    git_sha: Mapped[str | None] = mapped_column(String(40))
    ref: Mapped[str | None] = mapped_column(String(128))
    plugin_version: Mapped[str | None] = mapped_column(String(32))
    plugin_json: Mapped[str | None] = mapped_column(Text)
    bundled_components_json: Mapped[str | None] = mapped_column(Text)
    category: Mapped[str | None] = mapped_column(String(32))
    note: Mapped[str | None] = mapped_column(Text)
    homepage_url: Mapped[str | None] = mapped_column(String(500))
    upstream_marketplace_name: Mapped[str | None] = mapped_column(String(128))
    upstream_marketplace_source: Mapped[str | None] = mapped_column(String(500))


# Renamed: SkillSpec → kept as alias to McpSpec's sibling pattern for backwards compat (admin/seed scripts use it)
SkillSpec = Skill  # the new Skill class is itself the spec model


class ResourceVersion(Base):
    __tablename__ = "resource_versions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    resource_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("resources.id", ondelete="CASCADE"), nullable=False
    )
    version: Mapped[str] = mapped_column(String(32), nullable=False)
    content_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    git_commit_sha: Mapped[str | None] = mapped_column(String(40))
    changelog: Mapped[str | None] = mapped_column(Text)
    author_id: Mapped[int | None] = mapped_column(Integer)
    files_json: Mapped[str | None] = mapped_column(Text)
    storage_path: Mapped[str | None] = mapped_column(String(500))
    is_yanked: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (UniqueConstraint("resource_id", "version", name="uq_resource_version"),)

    # Backwards-compat alias for code that still uses skill_id
    @hybrid_property
    def skill_id(self):
        return self.resource_id

    @skill_id.setter
    def skill_id(self, value):
        self.resource_id = value


# Backwards-compat alias
SkillVersion = ResourceVersion


class ResourceInstall(Base):
    __tablename__ = "resource_installs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(Integer, nullable=False)
    resource_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("resources.id", ondelete="CASCADE"), nullable=False
    )
    client: Mapped[str | None] = mapped_column(String(32))
    version: Mapped[str | None] = mapped_column(String(50))
    source: Mapped[str] = mapped_column(String(16), nullable=False)
    installed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        UniqueConstraint("user_id", "resource_id", "client", name="uq_user_resource_client"),
        Index("idx_resource_installs_user_id", "user_id"),
        Index("idx_resource_installs_resource_id", "resource_id"),
    )

    @hybrid_property
    def skill_id(self):
        return self.resource_id

    @skill_id.setter
    def skill_id(self, value):
        self.resource_id = value


SkillInstall = ResourceInstall


class ResourceEvent(Base):
    __tablename__ = "resource_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(Integer, nullable=False)
    event_type: Mapped[str] = mapped_column(String(32), nullable=False)
    resource_id: Mapped[int | None] = mapped_column(Integer)
    metadata_: Mapped[dict | None] = mapped_column("metadata", JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        Index("idx_resource_events_user_id", "user_id"),
        Index("idx_resource_events_created_at", "created_at"),
        Index("idx_resource_events_type", "event_type"),
    )

    @hybrid_property
    def skill_id(self):
        return self.resource_id

    @skill_id.setter
    def skill_id(self, value):
        self.resource_id = value


# Backwards-compat alias for legacy UsageEvent imports
UsageEvent = ResourceEvent


class ResourceStar(Base):
    __tablename__ = "resource_stars"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(Integer, nullable=False)
    resource_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("resources.id", ondelete="CASCADE"), nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (UniqueConstraint("user_id", "resource_id", name="uq_user_resource_star"),)

    @hybrid_property
    def skill_id(self):
        return self.resource_id

    @skill_id.setter
    def skill_id(self, value):
        self.resource_id = value


SkillStar = ResourceStar


class ResourceTag(Base):
    __tablename__ = "resource_tags"

    resource_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("resources.id", ondelete="CASCADE"), primary_key=True
    )
    tag_id: Mapped[int] = mapped_column(Integer, primary_key=True)

    @hybrid_property
    def skill_id(self):
        return self.resource_id

    @skill_id.setter
    def skill_id(self, value):
        self.resource_id = value


SkillTag = ResourceTag


class ResourceVisibleDept(Base):
    """资源 -> 可见部门关联,仅当 Resource.visibility='restricted' 时生效。

    visibility='public' 时本表无对应行(全员可见);
    visibility='restricted' 时本表至少有一行,列出可见的部门(支持一级或二级)。

    查询规则:某用户可见 = resource.visibility='public'
                          OR 用户所属任一 dept_id ∈ 本表 dept_id 集合
    """

    __tablename__ = "resource_visible_depts"

    resource_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("resources.id", ondelete="CASCADE"), primary_key=True
    )
    dept_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("departments.id", ondelete="CASCADE"), primary_key=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    __table_args__ = (
        Index("idx_resource_visible_depts_dept_id", "dept_id"),
    )


class InternalAppVisibleDept(Base):
    """internal_apps -> 可见部门关联,语义同 ResourceVisibleDept。"""

    __tablename__ = "internal_app_visible_depts"

    app_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("internal_apps.id", ondelete="CASCADE"), primary_key=True
    )
    dept_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("departments.id", ondelete="CASCADE"), primary_key=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    __table_args__ = (
        Index("idx_app_visible_depts_dept_id", "dept_id"),
    )

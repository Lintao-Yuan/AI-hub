"""Resources unified architecture migration (additive, non-breaking).

Creates new `resources` (shared base) + `skill_specs` + `mcp_specs` tables
and a one-time snapshot copy from existing `skills`* tables. Does NOT drop
old `skills`, `skill_versions`, `skill_installs`, `usage_events`, `skill_stars`,
`skill_tags` tables — they continue to back the existing /api/skills/* routes.

This means:
  - Existing skill code paths (admin, stars, stats, third_party, upload,
    webhooks) keep working unchanged after this migration.
  - New /api/mcp/* routes operate on the new resources/mcp_specs tables.
  - For Phase 2 rollout, when new skills are published via legacy routes
    (admin, third_party sync), they go ONLY to the old `skills` table —
    drift relative to `resources WHERE type='skill'` accumulates. This is
    accepted; alembic 003 will drop old tables and rewrite consumers in a
    follow-up round.

Revision ID: 002
Revises: 001
Create Date: 2026-04-29
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import text

revision = "002"
down_revision = "001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # ── 1. Create new tables ────────────────────────────────────────
    op.create_table(
        "resources",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("type", sa.String(16), nullable=False),
        sa.Column("name", sa.String(128), nullable=False),
        sa.Column("display_name", sa.String(256), nullable=False),
        sa.Column("description", sa.Text),
        sa.Column("author_id", sa.Integer, nullable=False),
        sa.Column("icon_url", sa.String(500)),
        sa.Column("status", sa.String(32), default="draft"),
        sa.Column("visibility", sa.String(20), default="public"),
        sa.Column("source", sa.String(20), default="internal"),
        sa.Column("featured", sa.Boolean, default=False),
        sa.Column("install_count", sa.Integer, default=0),
        sa.Column("star_count", sa.Integer, default=0),
        sa.Column("download_count", sa.Integer, default=0),
        sa.Column("review_comment", sa.Text),
        sa.Column("github_pr_url", sa.String(500)),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.UniqueConstraint("type", "name", name="uq_resource_type_name"),
    )
    op.create_index("idx_resources_type", "resources", ["type"])
    op.create_index("idx_resources_status", "resources", ["status"])
    op.create_index("idx_resources_author_id", "resources", ["author_id"])
    op.create_index("idx_resources_source", "resources", ["source"])

    op.create_table(
        "skill_specs",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("resource_id", sa.Integer, sa.ForeignKey("resources.id", ondelete="CASCADE"), nullable=False, unique=True),
        sa.Column("github_path", sa.String(512)),
        sa.Column("github_owner", sa.String(128)),
        sa.Column("github_repo_name", sa.String(128)),
        sa.Column("github_skill_path", sa.String(512)),
        sa.Column("content_hash", sa.String(64)),
        sa.Column("files_json", sa.Text),
        sa.Column("last_synced_at", sa.DateTime(timezone=True)),
    )

    op.create_table(
        "mcp_specs",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("resource_id", sa.Integer, sa.ForeignKey("resources.id", ondelete="CASCADE"), nullable=False, unique=True),
        sa.Column("server_type", sa.String(16), nullable=False),
        sa.Column("command", sa.String(256)),
        sa.Column("args_json", sa.Text),
        sa.Column("env_required_json", sa.Text),
        sa.Column("env_default_json", sa.Text),
        sa.Column("url", sa.String(500)),
        sa.Column("headers_json", sa.Text),
        sa.Column("npm_package", sa.String(256)),
        sa.Column("homepage_url", sa.String(500)),
        sa.Column("available_tools_json", sa.Text),
        sa.Column("note", sa.Text),
    )

    op.create_table(
        "resource_versions",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("resource_id", sa.Integer, sa.ForeignKey("resources.id", ondelete="CASCADE"), nullable=False),
        sa.Column("version", sa.String(32), nullable=False),
        sa.Column("content_hash", sa.String(64), nullable=False),
        sa.Column("git_commit_sha", sa.String(40)),
        sa.Column("changelog", sa.Text),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.UniqueConstraint("resource_id", "version", name="uq_resource_version"),
    )

    op.create_table(
        "resource_installs",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("user_id", sa.Integer, nullable=False),
        sa.Column("resource_id", sa.Integer, sa.ForeignKey("resources.id", ondelete="CASCADE"), nullable=False),
        sa.Column("client", sa.String(32)),
        sa.Column("version", sa.String(50)),
        sa.Column("source", sa.String(16), nullable=False),
        sa.Column("installed_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.UniqueConstraint("user_id", "resource_id", "client", name="uq_user_resource_client"),
    )
    op.create_index("idx_resource_installs_user_id", "resource_installs", ["user_id"])
    op.create_index("idx_resource_installs_resource_id", "resource_installs", ["resource_id"])

    op.create_table(
        "resource_events",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("user_id", sa.Integer, nullable=False),
        sa.Column("event_type", sa.String(32), nullable=False),
        sa.Column("resource_id", sa.Integer),
        sa.Column("metadata", sa.JSON),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    op.create_index("idx_resource_events_user_id", "resource_events", ["user_id"])
    op.create_index("idx_resource_events_created_at", "resource_events", ["created_at"])
    op.create_index("idx_resource_events_type", "resource_events", ["event_type"])

    op.create_table(
        "resource_stars",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("user_id", sa.Integer, nullable=False),
        sa.Column("resource_id", sa.Integer, sa.ForeignKey("resources.id", ondelete="CASCADE"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.UniqueConstraint("user_id", "resource_id", name="uq_user_resource_star"),
    )

    op.create_table(
        "resource_tags",
        sa.Column("resource_id", sa.Integer, sa.ForeignKey("resources.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("tag_id", sa.Integer, primary_key=True),
    )

    # ── 2. Copy data from skills -> resources (preserve ids) ────────
    conn = op.get_bind()

    conn.execute(text("""
        INSERT INTO resources (
            id, type, name, display_name, description, author_id,
            icon_url, status, visibility, source, featured,
            install_count, star_count, download_count,
            review_comment, github_pr_url, created_at, updated_at
        )
        SELECT
            id, 'skill', name, display_name, description, author_id,
            icon_url,
            COALESCE(status, 'draft'),
            COALESCE(visibility, 'public'),
            COALESCE(source, 'internal'),
            COALESCE(featured, 0),
            COALESCE(install_count, 0),
            COALESCE(star_count, 0),
            COALESCE(download_count, 0),
            review_comment, github_pr_url, created_at, updated_at
        FROM skills
    """))

    conn.execute(text("""
        INSERT INTO skill_specs (
            resource_id, github_path, github_owner, github_repo_name,
            github_skill_path, content_hash, files_json, last_synced_at
        )
        SELECT id, github_path, github_owner, github_repo_name,
               github_skill_path, content_hash, files_json, last_synced_at
        FROM skills
    """))

    conn.execute(text("""
        INSERT INTO resource_versions (
            id, resource_id, version, content_hash, git_commit_sha, changelog, created_at
        )
        SELECT id, skill_id, version, content_hash, git_commit_sha, changelog, created_at
        FROM skill_versions
    """))

    conn.execute(text("""
        INSERT INTO resource_installs (
            id, user_id, resource_id, client, version, source, installed_at
        )
        SELECT id, user_id, skill_id, NULL, version, source, installed_at
        FROM skill_installs
    """))

    conn.execute(text("""
        INSERT INTO resource_events (
            id, user_id, event_type, resource_id, metadata, created_at
        )
        SELECT id, user_id, event_type, skill_id, metadata, created_at
        FROM usage_events
    """))

    conn.execute(text("""
        INSERT INTO resource_stars (id, user_id, resource_id, created_at)
        SELECT id, user_id, skill_id, created_at
        FROM skill_stars
    """))

    conn.execute(text("""
        INSERT INTO resource_tags (resource_id, tag_id)
        SELECT skill_id, tag_id FROM skill_tags
    """))

    # ── 3. (Intentionally do NOT drop old tables) ────────────────────
    # Old `skills`, `skill_versions`, `skill_installs`, `usage_events`,
    # `skill_stars`, `skill_tags` tables remain in place so existing
    # routers (admin, stars, stats, third_party, upload, webhooks)
    # keep working unchanged after this migration.
    #
    # The `resources` / `resource_*` tables hold a one-time snapshot of
    # the skill data at migration time; new MCP rows will be added there
    # by the new /api/mcp/* routes.
    #
    # Drift between old `skills` and `resources WHERE type='skill'` is
    # accepted for this round. A follow-up migration (003) will drop
    # the old tables once all skill-touching routers are rewritten.


def downgrade() -> None:
    """Drop the new resource* tables; old tables are unchanged."""
    op.drop_table("resource_tags")
    op.drop_table("resource_stars")
    op.drop_table("resource_events")
    op.drop_table("resource_installs")
    op.drop_table("resource_versions")
    op.drop_table("mcp_specs")
    op.drop_table("skill_specs")
    op.drop_table("resources")

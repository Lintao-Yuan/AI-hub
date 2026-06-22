"""Drop legacy skill tables, reshape skill_specs to use resource_id as PK
for SQLAlchemy joined-table inheritance.

Steps:
1. Catch up any drift: skills rows not yet in resources → INSERT
2. Reshape skill_specs: drop autoincrement `id`, make `resource_id` the PK
3. Reshape mcp_specs same way (for consistency, future Mcp ORM class)
4. Drop legacy tables: skills, skill_versions, skill_installs, skill_stars,
   skill_tags, usage_events

Revision ID: 003
Revises: 002
Create Date: 2026-04-29
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import text

revision = "003"
down_revision = "002"
branch_labels = None
depends_on = None


def upgrade() -> None:
    conn = op.get_bind()

    # ── 1. Catch up drift ──────────────────────────────────────────────
    # Insert any skills not yet mirrored into resources
    conn.execute(text("""
        INSERT INTO resources (
            id, type, name, display_name, description, author_id,
            icon_url, status, visibility, source, featured,
            install_count, star_count, download_count,
            review_comment, github_pr_url, created_at, updated_at
        )
        SELECT
            s.id, 'skill', s.name, s.display_name, s.description, s.author_id,
            s.icon_url,
            COALESCE(s.status, 'draft'),
            COALESCE(s.visibility, 'public'),
            COALESCE(s.source, 'internal'),
            COALESCE(s.featured, 0),
            COALESCE(s.install_count, 0),
            COALESCE(s.star_count, 0),
            COALESCE(s.download_count, 0),
            s.review_comment, s.github_pr_url, s.created_at, s.updated_at
        FROM skills s
        WHERE NOT EXISTS (SELECT 1 FROM resources r WHERE r.id = s.id)
    """))

    # Insert / update skill_specs for any new skills
    conn.execute(text("""
        INSERT OR REPLACE INTO skill_specs (
            resource_id, github_path, github_owner, github_repo_name,
            github_skill_path, content_hash, files_json, last_synced_at
        )
        SELECT id, github_path, github_owner, github_repo_name,
               github_skill_path, content_hash, files_json, last_synced_at
        FROM skills
    """))

    # Catch up resource_versions / installs / events / stars / tags
    conn.execute(text("""
        INSERT OR IGNORE INTO resource_versions (
            id, resource_id, version, content_hash, git_commit_sha, changelog, created_at
        )
        SELECT id, skill_id, version, content_hash, git_commit_sha, changelog, created_at
        FROM skill_versions
    """))
    conn.execute(text("""
        INSERT OR IGNORE INTO resource_installs (
            id, user_id, resource_id, client, version, source, installed_at
        )
        SELECT id, user_id, skill_id, NULL, version, source, installed_at
        FROM skill_installs
    """))
    conn.execute(text("""
        INSERT OR IGNORE INTO resource_events (
            id, user_id, event_type, resource_id, metadata, created_at
        )
        SELECT id, user_id, event_type, skill_id, metadata, created_at
        FROM usage_events
    """))
    conn.execute(text("""
        INSERT OR IGNORE INTO resource_stars (id, user_id, resource_id, created_at)
        SELECT id, user_id, skill_id, created_at FROM skill_stars
    """))
    conn.execute(text("""
        INSERT OR IGNORE INTO resource_tags (resource_id, tag_id)
        SELECT skill_id, tag_id FROM skill_tags
    """))

    # ── 2. Reshape skill_specs: make resource_id the PK ──────────────
    # SQLite doesn't support DROP COLUMN cleanly in older versions, but
    # batch_alter_table emulates it via table-rebuild.
    with op.batch_alter_table("skill_specs", recreate="always") as batch:
        batch.drop_column("id")
        # resource_id becomes the PK; preserve unique constraint by making it PK
        batch.alter_column("resource_id", existing_type=sa.Integer, nullable=False)
        batch.create_primary_key("pk_skill_specs", ["resource_id"])

    # ── 3. Reshape mcp_specs: same pattern ───────────────────────────
    with op.batch_alter_table("mcp_specs", recreate="always") as batch:
        batch.drop_column("id")
        batch.alter_column("resource_id", existing_type=sa.Integer, nullable=False)
        batch.create_primary_key("pk_mcp_specs", ["resource_id"])

    # ── 4. Drop legacy tables ────────────────────────────────────────
    op.drop_table("skill_tags")
    op.drop_table("skill_stars")
    op.drop_table("usage_events")
    op.drop_table("skill_installs")
    op.drop_table("skill_versions")
    op.drop_table("skills")


def downgrade() -> None:
    """Recreate legacy tables and copy data back from resource_*.

    Best-effort restore — keep data in resource_* in sync with rebuilt skills tables.
    """
    # Recreate skills (only the columns the original 001 had, minus phase 1)
    op.create_table(
        "skills",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("name", sa.String(128), nullable=False, unique=True),
        sa.Column("display_name", sa.String(256), nullable=False),
        sa.Column("description", sa.Text),
        sa.Column("author_id", sa.Integer, nullable=False),
        sa.Column("github_path", sa.String(512)),
        sa.Column("content_hash", sa.String(64)),
        sa.Column("status", sa.String(32), default="draft"),
        sa.Column("install_count", sa.Integer, default=0),
        sa.Column("review_comment", sa.Text),
        sa.Column("icon_url", sa.String(500)),
        sa.Column("featured", sa.Boolean, default=False),
        sa.Column("files_json", sa.Text),
        sa.Column("github_pr_url", sa.String(500)),
        sa.Column("visibility", sa.String(20), default="public"),
        sa.Column("star_count", sa.Integer, default=0),
        sa.Column("download_count", sa.Integer, default=0),
        sa.Column("source", sa.String(20), default="internal"),
        sa.Column("github_owner", sa.String(128)),
        sa.Column("github_repo_name", sa.String(128)),
        sa.Column("github_skill_path", sa.String(512)),
        sa.Column("last_synced_at", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )

    # Restore from resources + skill_specs join
    conn = op.get_bind()
    conn.execute(text("""
        INSERT INTO skills (
            id, name, display_name, description, author_id,
            github_path, content_hash, status, install_count,
            review_comment, icon_url, featured, files_json,
            github_pr_url, visibility, star_count, download_count,
            source, github_owner, github_repo_name, github_skill_path,
            last_synced_at, created_at, updated_at
        )
        SELECT
            r.id, r.name, r.display_name, r.description, r.author_id,
            s.github_path, s.content_hash, r.status, r.install_count,
            r.review_comment, r.icon_url, r.featured, s.files_json,
            r.github_pr_url, r.visibility, r.star_count, r.download_count,
            r.source, s.github_owner, s.github_repo_name, s.github_skill_path,
            s.last_synced_at, r.created_at, r.updated_at
        FROM resources r
        JOIN skill_specs s ON s.resource_id = r.id
        WHERE r.type = 'skill'
    """))

    # Restore other legacy tables from resource_*
    op.create_table(
        "skill_versions",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("skill_id", sa.Integer, nullable=False),
        sa.Column("version", sa.String(32), nullable=False),
        sa.Column("content_hash", sa.String(64), nullable=False),
        sa.Column("git_commit_sha", sa.String(40)),
        sa.Column("changelog", sa.Text),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.UniqueConstraint("skill_id", "version", name="uq_skill_version"),
    )
    conn.execute(text("""
        INSERT INTO skill_versions (id, skill_id, version, content_hash, git_commit_sha, changelog, created_at)
        SELECT id, resource_id, version, content_hash, git_commit_sha, changelog, created_at
        FROM resource_versions
    """))

    op.create_table(
        "skill_installs",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("user_id", sa.Integer, nullable=False),
        sa.Column("skill_id", sa.Integer, nullable=False),
        sa.Column("version", sa.String(50)),
        sa.Column("installed_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("source", sa.String(16), nullable=False),
        sa.UniqueConstraint("user_id", "skill_id", name="uq_user_skill"),
    )
    conn.execute(text("""
        INSERT INTO skill_installs (id, user_id, skill_id, version, installed_at, source)
        SELECT id, user_id, resource_id, version, installed_at, source
        FROM resource_installs
        WHERE client IS NULL
    """))

    op.create_table(
        "skill_stars",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("user_id", sa.Integer, nullable=False),
        sa.Column("skill_id", sa.Integer, nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.UniqueConstraint("user_id", "skill_id", name="uq_user_skill_star"),
    )
    conn.execute(text("""
        INSERT INTO skill_stars (id, user_id, skill_id, created_at)
        SELECT id, user_id, resource_id, created_at FROM resource_stars
    """))

    op.create_table(
        "skill_tags",
        sa.Column("skill_id", sa.Integer, primary_key=True),
        sa.Column("tag_id", sa.Integer, primary_key=True),
    )
    conn.execute(text("""
        INSERT INTO skill_tags (skill_id, tag_id)
        SELECT resource_id, tag_id FROM resource_tags
    """))

    op.create_table(
        "usage_events",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("user_id", sa.Integer, nullable=False),
        sa.Column("event_type", sa.String(32), nullable=False),
        sa.Column("skill_id", sa.Integer),
        sa.Column("metadata", sa.JSON),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    conn.execute(text("""
        INSERT INTO usage_events (id, user_id, event_type, skill_id, metadata, created_at)
        SELECT id, user_id, event_type, resource_id, metadata, created_at
        FROM resource_events
    """))

    # Reshape skill_specs back: add autoincrement id PK, make resource_id unique non-PK
    with op.batch_alter_table("skill_specs", recreate="always") as batch:
        batch.add_column(sa.Column("id", sa.Integer, primary_key=True, autoincrement=True))
        batch.drop_constraint("pk_skill_specs", type_="primary")
        batch.create_unique_constraint("uq_skill_specs_resource_id", ["resource_id"])

    with op.batch_alter_table("mcp_specs", recreate="always") as batch:
        batch.add_column(sa.Column("id", sa.Integer, primary_key=True, autoincrement=True))
        batch.drop_constraint("pk_mcp_specs", type_="primary")
        batch.create_unique_constraint("uq_mcp_specs_resource_id", ["resource_id"])

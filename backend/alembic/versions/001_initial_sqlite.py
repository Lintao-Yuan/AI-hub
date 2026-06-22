"""Initial SQLite schema — all tables.

Revision ID: 001
Create Date: 2026-04-22
"""

from alembic import op
import sqlalchemy as sa

revision = "001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    # ── users ──
    op.create_table(
        "users",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("en_name", sa.String(100)),
        sa.Column("email", sa.String(200)),
        sa.Column("mobile", sa.String(20)),
        sa.Column("feishu_open_id", sa.String(100), nullable=False, unique=True),
        sa.Column("feishu_user_id", sa.String(100)),
        sa.Column("feishu_union_id", sa.String(100)),
        sa.Column("department_id", sa.Integer),
        sa.Column("level1_dept_id", sa.Integer),
        sa.Column("level2_dept_id", sa.Integer),
        sa.Column("role", sa.String(20), default="user"),
        sa.Column("staff_type", sa.String(50)),
        sa.Column("status", sa.String(20), default="active"),
        sa.Column("avatar_url", sa.String(500)),
        sa.Column("job_title", sa.String(100)),
        sa.Column("last_login_at", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    op.create_index("idx_users_feishu_open_id", "users", ["feishu_open_id"])
    op.create_index("idx_users_department_id", "users", ["department_id"])
    op.create_index("idx_users_level1_dept_id", "users", ["level1_dept_id"])

    # ── skills ──
    op.create_table(
        "skills",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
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
    op.create_index("idx_skills_name", "skills", ["name"])
    op.create_index("idx_skills_status", "skills", ["status"])
    op.create_index("idx_skills_author_id", "skills", ["author_id"])
    op.create_index("idx_skills_source", "skills", ["source"])

    # ── skill_versions ──
    op.create_table(
        "skill_versions",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("skill_id", sa.Integer, nullable=False),
        sa.Column("version", sa.String(32), nullable=False),
        sa.Column("content_hash", sa.String(64), nullable=False),
        sa.Column("git_commit_sha", sa.String(40)),
        sa.Column("changelog", sa.Text),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.UniqueConstraint("skill_id", "version", name="uq_skill_version"),
    )

    # ── tags ──
    op.create_table(
        "tags",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("name", sa.String(64), nullable=False, unique=True),
        sa.Column("category", sa.String(32), nullable=False),
    )

    # ── skill_tags ──
    op.create_table(
        "skill_tags",
        sa.Column("skill_id", sa.Integer, primary_key=True),
        sa.Column("tag_id", sa.Integer, primary_key=True),
    )

    # ── skill_installs ──
    op.create_table(
        "skill_installs",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("user_id", sa.Integer, nullable=False),
        sa.Column("skill_id", sa.Integer, nullable=False),
        sa.Column("version", sa.String(50)),
        sa.Column("installed_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("source", sa.String(16), nullable=False),
        sa.UniqueConstraint("user_id", "skill_id", name="uq_user_skill"),
    )

    # ── usage_events ──
    op.create_table(
        "usage_events",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("user_id", sa.Integer, nullable=False),
        sa.Column("event_type", sa.String(32), nullable=False),
        sa.Column("skill_id", sa.Integer),
        sa.Column("metadata", sa.JSON),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    op.create_index("idx_events_user_id", "usage_events", ["user_id"])
    op.create_index("idx_events_created_at", "usage_events", ["created_at"])
    op.create_index("idx_events_type", "usage_events", ["event_type"])

    # ── third_party_cache ──
    op.create_table(
        "third_party_cache",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("github_owner", sa.String(128), nullable=False),
        sa.Column("github_repo", sa.String(128), nullable=False),
        sa.Column("content", sa.Text, nullable=False),
        sa.Column("content_hash", sa.String(64), nullable=False),
        sa.Column("cached_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("github_owner", "github_repo", name="uq_github_owner_repo"),
    )

    # ── departments ──
    op.create_table(
        "departments",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("feishu_dept_id", sa.String(100), nullable=False, unique=True),
        sa.Column("feishu_parent_dept_id", sa.String(100)),
        sa.Column("parent_id", sa.Integer),
        sa.Column("level", sa.SmallInteger, nullable=False, default=1),
        sa.Column("path", sa.String(500)),
        sa.Column("manager_user_id", sa.Integer),
        sa.Column("status", sa.String(20), default="active"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    op.create_index("idx_departments_feishu_dept_id", "departments", ["feishu_dept_id"])

    # ── feishu_sync_logs ──
    op.create_table(
        "feishu_sync_logs",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("sync_type", sa.String(20), nullable=False),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("total_count", sa.Integer, default=0),
        sa.Column("created_count", sa.Integer, default=0),
        sa.Column("updated_count", sa.Integer, default=0),
        sa.Column("error_message", sa.Text),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("finished_at", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )

    # ── skill_stars ──
    op.create_table(
        "skill_stars",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("user_id", sa.Integer, nullable=False),
        sa.Column("skill_id", sa.Integer, nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.UniqueConstraint("user_id", "skill_id", name="uq_user_skill_star"),
    )


def downgrade() -> None:
    op.drop_table("skill_stars")
    op.drop_table("feishu_sync_logs")
    op.drop_table("departments")
    op.drop_table("third_party_cache")
    op.drop_table("usage_events")
    op.drop_table("skill_installs")
    op.drop_table("skill_tags")
    op.drop_table("tags")
    op.drop_table("skill_versions")
    op.drop_table("skills")
    op.drop_table("users")

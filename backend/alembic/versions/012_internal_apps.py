"""012 — internal_apps + internal_app_comments

新增"应用"导航功能 (设计方案 v3)。

Revision ID: 012
Revises: 011
Create Date: 2026-05-11
"""

from alembic import op
import sqlalchemy as sa


revision = "012"
down_revision = "011"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "internal_apps",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("display_name", sa.String(length=200), nullable=False),
        sa.Column("url", sa.String(length=500), nullable=False),
        sa.Column("description", sa.String(length=500)),
        sa.Column("description_zh", sa.Text()),
        sa.Column("category", sa.String(length=50)),
        sa.Column("icon_emoji", sa.String(length=16), server_default="🔗"),
        sa.Column("icon_url", sa.String(length=500)),
        sa.Column("owner_team", sa.String(length=120)),
        sa.Column(
            "owner_user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
        ),
        sa.Column("tags", sa.JSON()),
        sa.Column("is_public", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="published"),
        sa.Column("changelog", sa.JSON()),
        sa.Column("click_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("last_checked_at", sa.DateTime(timezone=True)),
        sa.Column("health_status", sa.String(length=16), nullable=False, server_default="unknown"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.UniqueConstraint("name", name="uq_internal_apps_name"),
    )
    op.create_index("ix_internal_apps_name", "internal_apps", ["name"], unique=True)
    op.create_index("idx_apps_status_public", "internal_apps", ["status", "is_public"])
    op.create_index("idx_apps_category", "internal_apps", ["category"])

    op.create_table(
        "internal_app_comments",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "app_id",
            sa.Integer(),
            sa.ForeignKey("internal_apps.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column(
            "parent_id",
            sa.Integer(),
            sa.ForeignKey("internal_app_comments.id", ondelete="CASCADE"),
        ),
        sa.Column("root_id", sa.Integer()),
        sa.Column("reply_to_user_id", sa.Integer()),
        sa.Column("mentioned_open_ids", sa.JSON()),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("edited_at", sa.DateTime(timezone=True)),
        sa.Column("deleted_at", sa.DateTime(timezone=True)),
    )
    op.create_index(
        "idx_app_comments_app_root",
        "internal_app_comments",
        ["app_id", "root_id", "created_at"],
    )
    op.create_index(
        "idx_app_comments_user", "internal_app_comments", ["user_id"]
    )


def downgrade() -> None:
    op.drop_index("idx_app_comments_user", table_name="internal_app_comments")
    op.drop_index("idx_app_comments_app_root", table_name="internal_app_comments")
    op.drop_table("internal_app_comments")
    op.drop_index("idx_apps_category", table_name="internal_apps")
    op.drop_index("idx_apps_status_public", table_name="internal_apps")
    op.drop_index("ix_internal_apps_name", table_name="internal_apps")
    op.drop_table("internal_apps")

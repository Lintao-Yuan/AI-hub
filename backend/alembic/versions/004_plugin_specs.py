"""Add plugin_specs table for Plugin joined-table inheritance.

Mirrors the mcp_specs pattern. resource_id is the PK + FK to resources.id.

Revision ID: 004
Revises: 003
Create Date: 2026-04-30
"""

from alembic import op
import sqlalchemy as sa


revision = "004"
down_revision = "003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "plugin_specs",
        sa.Column(
            "resource_id",
            sa.Integer,
            sa.ForeignKey("resources.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("source_type", sa.String(16), nullable=False),  # 'github' | 'url' | 'local'
        sa.Column("source_repo", sa.String(256)),                 # 'obra/superpowers'
        sa.Column("source_path", sa.String(512)),                 # monorepo subdirectory
        sa.Column("git_sha", sa.String(40)),
        sa.Column("ref", sa.String(128)),
        sa.Column("plugin_version", sa.String(32)),
        sa.Column("plugin_json", sa.Text),                        # cached upstream plugin.json
        sa.Column("bundled_components_json", sa.Text),            # ["skill: x", "command: /y", ...]
        sa.Column("category", sa.String(32)),                     # '研发' | '办公' | '数据' | '集成'
        sa.Column("note", sa.Text),
        sa.Column("homepage_url", sa.String(500)),
    )


def downgrade() -> None:
    op.drop_table("plugin_specs")

"""Add upstream marketplace columns to plugin_specs.

Each curated plugin must reference its upstream marketplace (the one declared in
the source repo's .claude-plugin/marketplace.json) so that hctctl install can
write the correct marketplace name into ~/.claude/settings.json — making the
install indistinguishable from doing it directly via the upstream marketplace.

Revision ID: 005
Revises: 004
Create Date: 2026-04-30
"""

from alembic import op
import sqlalchemy as sa


revision = "005"
down_revision = "004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "plugin_specs",
        sa.Column("upstream_marketplace_name", sa.String(128), nullable=True),
    )
    op.add_column(
        "plugin_specs",
        sa.Column("upstream_marketplace_source", sa.String(500), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("plugin_specs", "upstream_marketplace_source")
    op.drop_column("plugin_specs", "upstream_marketplace_name")

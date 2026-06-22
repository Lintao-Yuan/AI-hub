"""add hctctl readiness fields to users

Revision ID: 018
Revises: 017
Create Date: 2026-06-09
"""

from alembic import op
import sqlalchemy as sa


revision = "018"
down_revision = "017"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("users") as batch_op:
        batch_op.add_column(sa.Column("hctctl_ready_at", sa.DateTime(timezone=True), nullable=True))
        batch_op.add_column(sa.Column("hctctl_last_reported_at", sa.DateTime(timezone=True), nullable=True))
        batch_op.add_column(sa.Column("hctctl_last_report_version", sa.String(length=32), nullable=True))
        batch_op.add_column(sa.Column("hctctl_ready_source", sa.String(length=32), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("users") as batch_op:
        batch_op.drop_column("hctctl_ready_source")
        batch_op.drop_column("hctctl_last_report_version")
        batch_op.drop_column("hctctl_last_reported_at")
        batch_op.drop_column("hctctl_ready_at")

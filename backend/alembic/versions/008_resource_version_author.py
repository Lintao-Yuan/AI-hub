"""Add author_id to resource_versions for the version-history card.

每条 SkillVersion 记录"是谁发的这一版"。 配合 changelog + git_commit_sha,
详情页可以展示 "v1.0.2 · 张三 · 修了 KML 乱码 · abc1234↗" 这种流水。

老数据 author_id 留空(NULL)— 前端兜底显示作者本人或 "—"。

Revision ID: 008
Revises: 007
Create Date: 2026-05-09
"""

from alembic import op
import sqlalchemy as sa


revision = "008"
down_revision = "007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("resource_versions", schema=None) as batch_op:
        batch_op.add_column(sa.Column("author_id", sa.Integer(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("resource_versions", schema=None) as batch_op:
        batch_op.drop_column("author_id")

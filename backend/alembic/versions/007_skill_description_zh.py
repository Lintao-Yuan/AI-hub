"""Add description_zh to skill_specs.

Skill 的 `description`(继承自 resources)从 SKILL.md frontmatter 直接抽出来,
绝大多数为英文,对非技术用户不友好。新增 `description_zh` 由发布人/管理员手填,
用户端展示时优先 description_zh,空则 fallback description。

只给 skill_specs 加,不动 mcp_specs / plugin_specs:
  - mcp 的 description 一直是发布时手填的中文
  - plugin 也类似

Revision ID: 007
Revises: 006
Create Date: 2026-05-08
"""

from alembic import op
import sqlalchemy as sa


revision = "007"
down_revision = "006"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("skill_specs", schema=None) as batch_op:
        batch_op.add_column(sa.Column("description_zh", sa.Text(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("skill_specs", schema=None) as batch_op:
        batch_op.drop_column("description_zh")

"""013 — resource_visible_depts + internal_app_visible_depts

新增"按部门可见"功能 (设计方案 v3.x)。

Resource.visibility 之前只有 "public",现在扩展为:
  - "public"     : 全员可见 (默认,行为不变)
  - "restricted" : 仅 resource_visible_depts 中列出的部门可见

internal_apps 同理,通过 internal_app_visible_depts 关联。

old visibility 值 "public" 保持不变,所有存量数据不需要迁移。

Revision ID: 013
Revises: 012
Create Date: 2026-05-13
"""

from alembic import op
import sqlalchemy as sa


revision = "013"
down_revision = "012"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "resource_visible_depts",
        sa.Column(
            "resource_id",
            sa.Integer(),
            sa.ForeignKey("resources.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "dept_id",
            sa.Integer(),
            sa.ForeignKey("departments.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
    )
    op.create_index(
        "idx_resource_visible_depts_dept_id",
        "resource_visible_depts",
        ["dept_id"],
    )

    op.create_table(
        "internal_app_visible_depts",
        sa.Column(
            "app_id",
            sa.Integer(),
            sa.ForeignKey("internal_apps.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "dept_id",
            sa.Integer(),
            sa.ForeignKey("departments.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
    )
    op.create_index(
        "idx_app_visible_depts_dept_id",
        "internal_app_visible_depts",
        ["dept_id"],
    )


def downgrade() -> None:
    op.drop_index(
        "idx_app_visible_depts_dept_id", table_name="internal_app_visible_depts"
    )
    op.drop_table("internal_app_visible_depts")
    op.drop_index(
        "idx_resource_visible_depts_dept_id", table_name="resource_visible_depts"
    )
    op.drop_table("resource_visible_depts")

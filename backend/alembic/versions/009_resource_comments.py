"""Comment system: resource_comments table + user notification toggles.

resource_comments:
  - 三类资源(skill / mcp / plugin)通用,挂在 resources.id
  - 楼中楼(B 站模型):parent_id 指向被回复的具体评论
                     root_id  指向所属"楼"的顶层评论 id
  - 软删:deleted_at,UI 占位「该评论已删除」,子回复不丢

users.notify_*: 三档通知偏好,默认全开
  - notify_comment      我发布的资源被评论 → 推飞书
  - notify_reply_me     有人回复我        → 推飞书
  - notify_mentioned    有人 @ 我          → 推飞书

Revision ID: 009
Revises: 008
Create Date: 2026-05-09
"""

from alembic import op
import sqlalchemy as sa


revision = "009"
down_revision = "008"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "resource_comments",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("resource_id", sa.Integer(), sa.ForeignKey("resources.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("parent_id", sa.Integer(), sa.ForeignKey("resource_comments.id", ondelete="CASCADE"), nullable=True),
        sa.Column("root_id", sa.Integer(), nullable=True),
        sa.Column("reply_to_user_id", sa.Integer(), nullable=True),
        sa.Column("mentioned_open_ids", sa.JSON(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("edited_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index(
        "idx_comments_resource_root",
        "resource_comments",
        ["resource_id", "root_id", "created_at"],
    )
    op.create_index("idx_comments_user", "resource_comments", ["user_id"])

    with op.batch_alter_table("users", schema=None) as batch_op:
        batch_op.add_column(sa.Column("notify_comment", sa.Boolean(), server_default=sa.true(), nullable=False))
        batch_op.add_column(sa.Column("notify_reply_me", sa.Boolean(), server_default=sa.true(), nullable=False))
        batch_op.add_column(sa.Column("notify_mentioned", sa.Boolean(), server_default=sa.true(), nullable=False))


def downgrade() -> None:
    op.drop_index("idx_comments_user", table_name="resource_comments")
    op.drop_index("idx_comments_resource_root", table_name="resource_comments")
    op.drop_table("resource_comments")
    with op.batch_alter_table("users", schema=None) as batch_op:
        batch_op.drop_column("notify_mentioned")
        batch_op.drop_column("notify_reply_me")
        batch_op.drop_column("notify_comment")

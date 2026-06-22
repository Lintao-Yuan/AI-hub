"""Persist Feishu user_access_token + refresh_token on User.

评论通知优先用"评论人本人的飞书 token"给收件人发消息(收件人飞书里看到的发件人就是评论人,
而不是 Bot)。token 默认 2 小时过期,refresh_token 默认 30 天过期 — 后端调发消息接口前
检查 expires_at,过期就用 refresh_token 自动续期。

字段都允许为空 — 老用户在重新 OAuth 登录前没有 token,通知会自动 fallback 到 Bot。

Revision ID: 010
Revises: 009
Create Date: 2026-05-10
"""

from alembic import op
import sqlalchemy as sa


revision = "010"
down_revision = "009"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("users", schema=None) as batch_op:
        batch_op.add_column(sa.Column("feishu_access_token", sa.Text(), nullable=True))
        batch_op.add_column(sa.Column("feishu_refresh_token", sa.Text(), nullable=True))
        batch_op.add_column(sa.Column("feishu_token_expires_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("users", schema=None) as batch_op:
        batch_op.drop_column("feishu_token_expires_at")
        batch_op.drop_column("feishu_refresh_token")
        batch_op.drop_column("feishu_access_token")

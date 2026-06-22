"""skill_specs.category 数据回填 — 从 resource_tags 推断写入 category 列。

背景:大多数 skill 的 spec.category 是 NULL,但 tag 已经携带分类(研发/办公业务等)。
前端列表用 tag 兜底显示分类徽章,后端筛选只查 category 列 → 选某分类时筛不全。

修复:把 tag 上的 v4 分类回填到 skill_specs.category。

优先级:研发 > 数据 > 办公业务 > 文档与设计 > 其他(避免一个 skill 多 tag 时选到"其他")。

Revision ID: 016
Revises: 015
Create Date: 2026-05-14
"""

from alembic import op
import sqlalchemy as sa


revision = "016"
down_revision = "015"
branch_labels = None
depends_on = None


# 取 tag 时的优先级。越靠前越具体。
PRIORITY = ["研发", "数据", "办公业务", "文档与设计", "其他"]


def upgrade() -> None:
    bind = op.get_bind()

    # 找出所有 spec.category 为 NULL 的 skill_specs
    rows = bind.execute(
        sa.text(
            "SELECT resource_id FROM skill_specs WHERE category IS NULL"
        )
    ).fetchall()

    for (rid,) in rows:
        # 取该资源所有 v4 分类相关的 tag
        tag_rows = bind.execute(
            sa.text(
                "SELECT t.name FROM resource_tags rt "
                "JOIN tags t ON t.id = rt.tag_id "
                "WHERE rt.resource_id = :rid AND t.name IN :cats"
            ).bindparams(sa.bindparam("cats", expanding=True)),
            {"rid": rid, "cats": PRIORITY},
        ).fetchall()
        tags = {r[0] for r in tag_rows}
        if not tags:
            continue
        # 按优先级选第一个命中
        for cat in PRIORITY:
            if cat in tags:
                bind.execute(
                    sa.text(
                        "UPDATE skill_specs SET category = :c WHERE resource_id = :rid"
                    ),
                    {"c": cat, "rid": rid},
                )
                break


def downgrade() -> None:
    """不可逆 — 数据补齐不还原。"""
    pass

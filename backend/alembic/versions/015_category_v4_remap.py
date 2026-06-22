"""分类 v4 — 11 类归并为 5 大类的一次性数据迁移。

v3 (11 类) → v4 (5 类) 映射:
  编码开发 / 测试调试 / DevOps / AI 构建        → 研发
  文档写作 / 设计多媒体                          → 文档与设计
  数据分析                                        → 数据
  办公协作 / 项目研发 / 业务系统                  → 办公业务
  其他                                            → 其他

迁移步骤:
1. tags 表:重命名(若 v4 名字已存在则合并 resource_tags 并删旧 tag)
2. tags 表:补全 v4 的 5 个名字,缺啥加啥
3. spec 表 + internal_apps 表的 category 字符串列:逐条 UPDATE

Revision ID: 015
Revises: 014
Create Date: 2026-05-14
"""

from alembic import op
import sqlalchemy as sa


revision = "015"
down_revision = "014"
branch_labels = None
depends_on = None


# v3 → v4。多对一,所以 tags 表合并时要小心去重。
V3_TO_V4: dict[str, str] = {
    "编码开发": "研发",
    "测试调试": "研发",
    "DevOps": "研发",
    "AI 构建": "研发",
    "文档写作": "文档与设计",
    "设计多媒体": "文档与设计",
    "数据分析": "数据",
    "办公协作": "办公业务",
    "项目研发": "办公业务",
    "业务系统": "办公业务",
    # "其他" 不变
}

V4_CATEGORIES = ["研发", "文档与设计", "数据", "办公业务", "其他"]


def upgrade() -> None:
    bind = op.get_bind()

    # 1) tags 表合并/重命名
    for old, new in V3_TO_V4.items():
        if old == new:
            continue
        old_row = bind.execute(
            sa.text("SELECT id FROM tags WHERE name = :n"), {"n": old}
        ).fetchone()
        if not old_row:
            continue
        old_id = old_row[0]

        new_row = bind.execute(
            sa.text("SELECT id FROM tags WHERE name = :n"), {"n": new}
        ).fetchone()
        if new_row:
            # new 已存在:把 old 的 resource_tags 改指到 new,去重后删 old tag
            new_id = new_row[0]
            bind.execute(
                sa.text(
                    "UPDATE OR IGNORE resource_tags SET tag_id = :new WHERE tag_id = :old"
                ),
                {"new": new_id, "old": old_id},
            )
            bind.execute(
                sa.text("DELETE FROM resource_tags WHERE tag_id = :old"),
                {"old": old_id},
            )
            bind.execute(sa.text("DELETE FROM tags WHERE id = :id"), {"id": old_id})
        else:
            # new 还没建:直接 rename
            bind.execute(
                sa.text("UPDATE tags SET name = :new WHERE id = :id"),
                {"new": new, "id": old_id},
            )

    # 2) 补全 v4 全集
    for cat in V4_CATEGORIES:
        exists = bind.execute(
            sa.text("SELECT 1 FROM tags WHERE name = :n"), {"n": cat}
        ).fetchone()
        if not exists:
            bind.execute(
                sa.text("INSERT INTO tags (name, category) VALUES (:n, 'general')"),
                {"n": cat},
            )

    # 3) spec 表 + internal_apps 表的 category 列归一化
    for tbl in ("skill_specs", "mcp_specs", "plugin_specs", "internal_apps"):
        rows = bind.execute(
            sa.text(f"SELECT DISTINCT category FROM {tbl} WHERE category IS NOT NULL")
        ).fetchall()
        for (old_val,) in rows:
            new_val = _normalize(old_val)
            if new_val and new_val != old_val:
                bind.execute(
                    sa.text(f"UPDATE {tbl} SET category = :new WHERE category = :old"),
                    {"new": new_val, "old": old_val},
                )


def _normalize(c: str | None) -> str | None:
    """与 app/utils/categories.py 同步,独立实现以免 migration import 业务代码。"""
    if c is None:
        return None
    s = c.strip()
    if not s:
        return None
    if s in V4_CATEGORIES:
        return s
    if s in V3_TO_V4:
        return V3_TO_V4[s]
    # v2 → v3 → v4
    v2_to_v3 = {"飞书集成": "办公协作", "代码生成": "编码开发", "效率工具": "其他"}
    if s in v2_to_v3:
        v3 = v2_to_v3[s]
        return V3_TO_V4.get(v3, v3 if v3 in V4_CATEGORIES else "其他")
    # v1 → v3 → v4
    v1_to_v3 = {"研发": "编码开发", "办公": "办公协作", "数据": "数据分析", "集成": "办公协作"}
    if s in v1_to_v3:
        v3 = v1_to_v3[s]
        return V3_TO_V4.get(v3, "其他")
    return "其他"


def downgrade() -> None:
    """downgrade 不还原数据 — 多对一归并不可逆。tags 表也不动。"""
    pass

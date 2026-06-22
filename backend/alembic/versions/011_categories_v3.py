"""分类 v3 — 7 类 → 11 类迁移。

设计参考 backend/app/utils/categories.py 顶部说明。

迁移步骤:
1. 把 `tags` 表里的旧名重命名为新名(同名直接 update,name 列有 UNIQUE 约束)
2. 新增 v3 中没在旧表里的类目(项目研发 / 设计多媒体 / AI 构建 / 业务系统 / 编码开发 / 办公协作 / 其他)
   - 注意:旧表里"代码生成→编码开发""飞书集成→办公协作""效率工具→其他" 已经在第 1 步靠重命名解决,
     不会重复。
3. 把 spec 表(skill_specs / mcp_specs / plugin_specs)的 `category` 字符串列也归一化
4. resource_tags 不用动 — 它存的是 tag_id,tag 重命名后自动跟着变。
   唯一例外:如果旧库里同时存在两个旧值 → 同一个新值(不会发生,因为映射是 1:1),会导致重复 (resource_id, tag_id)。

Revision ID: 011
Revises: 010
Create Date: 2026-05-11
"""

from alembic import op
import sqlalchemy as sa


revision = "011"
down_revision = "010"
branch_labels = None
depends_on = None


# v2 → v3 单射映射(1:1,不会冲突)
RENAME = {
    "飞书集成": "办公协作",
    "代码生成": "编码开发",
    "效率工具": "其他",
}

# v3 全集
V3_CATEGORIES = [
    "编码开发", "测试调试", "文档写作", "数据分析",
    "办公协作", "项目研发", "DevOps", "设计多媒体",
    "AI 构建", "业务系统", "其他",
]


def upgrade() -> None:
    bind = op.get_bind()

    # 1) tags 表:重命名旧条目
    for old, new in RENAME.items():
        # 如果新名已经存在(理论上不会),先删掉旧的,resource_tags 行会指向已存在的新 id
        existing_new = bind.execute(
            sa.text("SELECT id FROM tags WHERE name = :n"), {"n": new}
        ).fetchone()
        existing_old = bind.execute(
            sa.text("SELECT id FROM tags WHERE name = :n"), {"n": old}
        ).fetchone()
        if existing_old and existing_new and existing_old[0] != existing_new[0]:
            # 把指向 old 的 resource_tags 重定向到 new(去重)
            bind.execute(
                sa.text(
                    "UPDATE OR IGNORE resource_tags SET tag_id = :new_id WHERE tag_id = :old_id"
                ),
                {"new_id": existing_new[0], "old_id": existing_old[0]},
            )
            bind.execute(
                sa.text("DELETE FROM resource_tags WHERE tag_id = :old_id"),
                {"old_id": existing_old[0]},
            )
            bind.execute(
                sa.text("DELETE FROM tags WHERE id = :id"),
                {"id": existing_old[0]},
            )
        elif existing_old and not existing_new:
            bind.execute(
                sa.text("UPDATE tags SET name = :new WHERE id = :id"),
                {"new": new, "id": existing_old[0]},
            )

    # 2) tags 表:补全 v3 全集中尚未存在的条目
    for cat in V3_CATEGORIES:
        exists = bind.execute(
            sa.text("SELECT 1 FROM tags WHERE name = :n"), {"n": cat}
        ).fetchone()
        if not exists:
            # category 列是 NOT NULL,统一填 'general'(原来的语义已经不重要了)
            bind.execute(
                sa.text("INSERT INTO tags (name, category) VALUES (:n, 'general')"),
                {"n": cat},
            )

    # 3) spec 表的 category 列归一化(原值多半是 v2 的 7 类 / 英文 / NULL)
    spec_tables = ["skill_specs", "mcp_specs", "plugin_specs"]
    for tbl in spec_tables:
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
    """与 app/utils/categories.py:normalize_category 同步。这里独立实现避免运行时 import 业务代码。"""
    if c is None:
        return None
    s = c.strip()
    if not s:
        return None
    if s in V3_CATEGORIES:
        return s
    if s in RENAME:
        return RENAME[s]
    legacy_v1 = {"研发": "编码开发", "办公": "办公协作", "数据": "数据分析",
                 "集成": "办公协作"}
    if s in legacy_v1:
        return legacy_v1[s]
    en = {
        "development": "编码开发", "code": "编码开发", "coding": "编码开发",
        "testing": "测试调试", "test": "测试调试", "debug": "测试调试",
        "documentation": "文档写作", "docs": "文档写作", "writing": "文档写作",
        "data": "数据分析", "database": "数据分析", "analytics": "数据分析",
        "office": "办公协作", "productivity": "办公协作", "feishu": "办公协作",
        "lark": "办公协作", "communication": "办公协作", "collaboration": "办公协作",
        "project": "项目研发", "pm": "项目研发",
        "devops": "DevOps", "deployment": "DevOps", "ci": "DevOps", "infra": "DevOps",
        "design": "设计多媒体", "media": "设计多媒体",
        "ai": "AI 构建", "agent": "AI 构建", "llm": "AI 构建", "rag": "AI 构建",
        "business": "业务系统", "crm": "业务系统", "hr": "业务系统",
        "finance": "业务系统", "integration": "业务系统",
        "other": "其他", "misc": "其他",
    }
    return en.get(s.lower(), "其他")


def downgrade() -> None:
    """downgrade 不还原数据(语义上无法可逆),只逆向 rename。"""
    bind = op.get_bind()
    for old, new in RENAME.items():
        # 反向重命名,如果可以
        existing = bind.execute(
            sa.text("SELECT id FROM tags WHERE name = :n"), {"n": new}
        ).fetchone()
        if existing:
            bind.execute(
                sa.text("UPDATE tags SET name = :old WHERE id = :id"),
                {"old": old, "id": existing[0]},
            )
    # 新增的 v3-only 类目保留(删除会丢用户已有的关联),不动

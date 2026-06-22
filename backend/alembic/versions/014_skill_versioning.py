"""014 — skill versioning: rollback + yank

为支持"管理员全局回退"和"撤回(yank)"功能,在现有 resources / resource_versions
表上加字段。

resources 表:
  + current_version_id (FK -> resource_versions.id, nullable)
    指向当前活跃版本。回退就改这一行,事务原子。
    nullable: 现存资源在数据迁移脚本里再回填 1.0.0 版本的 id。

resource_versions 表:
  + files_json   TEXT   该版本所有文件内容的 JSON 快照(回退时直接还原)
  + storage_path TEXT   文件系统位置,如 "skills/lark-doc/1.2.0"
  + is_yanked    BOOL   撤回标志,yank 后 manifest 不再向新用户分发

注意:不在 resource_versions 加 is_current 布尔字段 — 用 resources.current_version_id
FK 方式,DB 层天然保证"每个 Skill 只有一个 current"。

Revision ID: 014
Revises: 013
Create Date: 2026-05-13
"""

from alembic import op
import sqlalchemy as sa


revision = "014"
down_revision = "013"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # SQLite 不支持 ALTER 加 FK,batch_alter_table 会自动用"复制重建"绕过
    with op.batch_alter_table("resources") as batch:
        batch.add_column(
            sa.Column(
                "current_version_id",
                sa.Integer(),
                sa.ForeignKey(
                    "resource_versions.id",
                    ondelete="SET NULL",
                    use_alter=True,
                    name="fk_resources_current_version_id",
                ),
                nullable=True,
            )
        )

    with op.batch_alter_table("resource_versions") as batch:
        batch.add_column(sa.Column("files_json", sa.Text(), nullable=True))
        batch.add_column(sa.Column("storage_path", sa.String(500), nullable=True))
        batch.add_column(
            sa.Column(
                "is_yanked",
                sa.Boolean(),
                nullable=False,
                server_default=sa.false(),
            )
        )

    op.create_index(
        "idx_resources_current_version_id",
        "resources",
        ["current_version_id"],
    )

    # ── 数据回填:为所有已 published 的 resource 创建一条 1.0.0 ResourceVersion 记录 ──
    # 注意:content_hash 在 skill_specs 表上(不在 resources),只有 type='skill' 的资源有。
    # mcp / plugin 类型没有 content_hash 概念,只回填 skill。
    conn = op.get_bind()

    rows = conn.execute(
        sa.text(
            "SELECT r.id, COALESCE(s.content_hash, '') AS hash "
            "FROM resources r "
            "LEFT JOIN skill_specs s ON s.resource_id = r.id "
            "WHERE r.status='published' AND r.type='skill'"
        )
    ).fetchall()

    for row in rows:
        # 是否已经有任何版本记录? 有就跳过(避免重复)
        existing = conn.execute(
            sa.text(
                "SELECT id FROM resource_versions WHERE resource_id=:rid LIMIT 1"
            ),
            {"rid": row.id},
        ).first()
        if existing:
            # 已有版本记录,把 current_version_id 指向最新一条
            latest = conn.execute(
                sa.text(
                    "SELECT id FROM resource_versions "
                    "WHERE resource_id=:rid ORDER BY id DESC LIMIT 1"
                ),
                {"rid": row.id},
            ).first()
            conn.execute(
                sa.text(
                    "UPDATE resources SET current_version_id=:vid WHERE id=:rid"
                ),
                {"vid": latest.id, "rid": row.id},
            )
            continue

        # 没版本记录,建一条 1.0.0
        result = conn.execute(
            sa.text(
                "INSERT INTO resource_versions "
                "(resource_id, version, content_hash, created_at, is_yanked) "
                "VALUES (:rid, '1.0.0', :hash, CURRENT_TIMESTAMP, 0)"
            ),
            {"rid": row.id, "hash": row.hash},
        )
        new_id = result.inserted_primary_key[0] if result.inserted_primary_key else None
        if new_id is None:
            # 某些 DB 拿不到 lastrowid 时,再查一次
            new_id = conn.execute(
                sa.text(
                    "SELECT id FROM resource_versions "
                    "WHERE resource_id=:rid AND version='1.0.0'"
                ),
                {"rid": row.id},
            ).scalar()

        conn.execute(
            sa.text(
                "UPDATE resources SET current_version_id=:vid WHERE id=:rid"
            ),
            {"vid": new_id, "rid": row.id},
        )


def downgrade() -> None:
    op.drop_index("idx_resources_current_version_id", table_name="resources")

    with op.batch_alter_table("resource_versions") as batch:
        batch.drop_column("is_yanked")
        batch.drop_column("storage_path")
        batch.drop_column("files_json")

    with op.batch_alter_table("resources") as batch:
        batch.drop_column("current_version_id")

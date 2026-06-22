"""visibility v2 — 把"全员可见"语义糖化为"勾全部门"。

模型变更:
- 公司内部资源必须至少有一个 visible_dept_ids 条目
  - 旧 visibility=public 的 internal 资源 → 补全所有 level=1 部门
  - 旧 visibility=restricted 的 internal 资源 → 已有,不动
- 第三方资源不参与部门过滤
  - 第三方资源的 visible_dept_ids 一律清空(无意义)
- internal_apps 同样规则:is_public=True 的 app → 补全所有 level=1 部门

Resource.visibility / InternalApp.is_public 字段保留(语义糖),实际过滤看 visible_dept_ids。

Revision ID: 017
Revises: 016
Create Date: 2026-05-14
"""

from alembic import op
import sqlalchemy as sa


revision = "017"
down_revision = "016"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()

    level1_dept_ids = [
        r[0]
        for r in bind.execute(
            sa.text(
                "SELECT id FROM departments WHERE level = 1 AND status = 'active'"
            )
        ).fetchall()
    ]
    if not level1_dept_ids:
        # 没有部门数据(应该至少跑过一次飞书同步)。直接退出,等同步后再升级
        return

    # 1) 公司内部资源:public → 补全所有 level1 部门
    internal_public_ids = [
        r[0]
        for r in bind.execute(
            sa.text(
                "SELECT id FROM resources WHERE source = 'internal' AND visibility = 'public'"
            )
        ).fetchall()
    ]
    for rid in internal_public_ids:
        # 防御:可能已经手工补过部门
        existing = {
            r[0]
            for r in bind.execute(
                sa.text(
                    "SELECT dept_id FROM resource_visible_depts WHERE resource_id = :rid"
                ),
                {"rid": rid},
            ).fetchall()
        }
        for did in level1_dept_ids:
            if did in existing:
                continue
            bind.execute(
                sa.text(
                    "INSERT INTO resource_visible_depts (resource_id, dept_id) VALUES (:rid, :did)"
                ),
                {"rid": rid, "did": did},
            )

    # 2) 第三方资源:清空 visible_dept_ids (新模型下第三方不走部门过滤)
    bind.execute(
        sa.text(
            "DELETE FROM resource_visible_depts WHERE resource_id IN "
            "(SELECT id FROM resources WHERE source = 'third_party')"
        )
    )

    # 3) internal_apps: is_public=1 → 补全所有 level1 部门
    public_app_ids = [
        r[0]
        for r in bind.execute(
            sa.text("SELECT id FROM internal_apps WHERE is_public = 1")
        ).fetchall()
    ]
    for aid in public_app_ids:
        existing = {
            r[0]
            for r in bind.execute(
                sa.text(
                    "SELECT dept_id FROM internal_app_visible_depts WHERE app_id = :aid"
                ),
                {"aid": aid},
            ).fetchall()
        }
        for did in level1_dept_ids:
            if did in existing:
                continue
            bind.execute(
                sa.text(
                    "INSERT INTO internal_app_visible_depts (app_id, dept_id) VALUES (:aid, :did)"
                ),
                {"aid": aid, "did": did},
            )


def downgrade() -> None:
    """不可逆 — 部门补全无法精确撤销。tags / visibility 字段不动。"""
    pass

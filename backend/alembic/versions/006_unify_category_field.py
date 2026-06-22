"""Add unified `category` column to skill_specs and mcp_specs.

Aligns with plugin_specs which already has category. The frontend shows the
same 5-category chip filter (研发/办公/数据/集成/其他) for all 3 resource types.

Also normalizes existing plugin_specs.category English values (legacy seed
data: 'Development', 'Data', etc.) to the Chinese vocabulary, since the
admin UI and user-facing UI now share the same options.

Revision ID: 006
Revises: 005
Create Date: 2026-04-30
"""

from alembic import op
import sqlalchemy as sa


revision = "006"
down_revision = "005"
branch_labels = None
depends_on = None


# upstream English category → 5 Chinese categories
EN_TO_CN = {
    "development": "研发",
    "data": "数据",
    "database": "数据",
    "productivity": "办公",
    "design": "办公",
    "integration": "集成",
    "security": "其他",
    "monitoring": "其他",
    "deployment": "其他",
    "learning": "其他",
    "math": "其他",
    "testing": "研发",
    "automation": "集成",
    "location": "其他",
}


def upgrade() -> None:
    op.add_column("skill_specs", sa.Column("category", sa.String(32), nullable=True))
    op.add_column("mcp_specs", sa.Column("category", sa.String(32), nullable=True))

    # Normalize legacy English plugin categories to Chinese
    bind = op.get_bind()
    rows = bind.execute(sa.text("SELECT resource_id, category FROM plugin_specs WHERE category IS NOT NULL")).fetchall()
    for resource_id, cat in rows:
        if cat in ("研发", "办公", "数据", "集成", "其他"):
            continue
        normalized = EN_TO_CN.get((cat or "").lower().strip(), "其他")
        bind.execute(
            sa.text("UPDATE plugin_specs SET category = :c WHERE resource_id = :rid"),
            {"c": normalized, "rid": resource_id},
        )


def downgrade() -> None:
    op.drop_column("mcp_specs", "category")
    op.drop_column("skill_specs", "category")

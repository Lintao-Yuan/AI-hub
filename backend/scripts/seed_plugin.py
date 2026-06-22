"""Seed initial Plugin entries into resources/plugin_specs tables.

Idempotent: re-running updates existing entries by name. Run AFTER alembic 004.

Usage:
    cd backend && .venv/Scripts/python scripts/seed_plugin.py
"""

from __future__ import annotations

import asyncio
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import select  # noqa: E402
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine  # noqa: E402

from app.models.resource import PluginSpec, Resource  # noqa: E402
from app.services.plugin_service import fetch_from_github  # noqa: E402

DB_URL = "sqlite+aiosqlite:///data/skills_hub.db"
DEFAULT_AUTHOR_ID = 1


# 5 external seeds for Phase 3.A bootstrap.
# SHA values are pinned at seed time; admin can bump via /admin/plugin/{id}/sync.
SEED: list[dict] = [
    {
        "name": "superpowers",
        "display_name": "Superpowers",
        "description": "TDD / 调试 / 重构 30+ skill 合集 — Jesse Vincent 出品,跨 Claude Code / Cursor / Codex 五端可用。",
        "source_type": "github",
        "source_repo": "obra/superpowers",
        "source_path": None,
        "git_sha": "10a99348fa9d40c3b5a1894c97cee1c5be4cb2d6",
        "ref": "main",
        "category": "研发",
        "homepage_url": "https://github.com/obra/superpowers",
    },
    {
        "name": "code-review",
        "display_name": "Code Review",
        "description": "Anthropic 官方代码审查 plugin — 五次 review pass + 上下文加载 skill。",
        "source_type": "github",
        "source_repo": "anthropics/claude-code",
        "source_path": "plugins/code-review",
        "git_sha": "0000000000000000000000000000000000000000",
        "ref": "main",
        "category": "研发",
        "homepage_url": "https://github.com/anthropics/claude-code",
    },
    {
        "name": "pr-review-toolkit",
        "display_name": "PR Review Toolkit",
        "description": "PR 审查工作流 — 自动调起 reviewer subagent + 评论汇总。",
        "source_type": "github",
        "source_repo": "anthropics/claude-code",
        "source_path": "plugins/pr-review-toolkit",
        "git_sha": "0000000000000000000000000000000000000000",
        "ref": "main",
        "category": "研发",
        "homepage_url": "https://github.com/anthropics/claude-code",
    },
    {
        "name": "feature-dev",
        "display_name": "Feature Dev (7-Phase)",
        "description": "7 阶段开发流程 — Plan → Spec → Test → Code → Review → Refactor → Ship。",
        "source_type": "github",
        "source_repo": "anthropics/claude-code",
        "source_path": "plugins/feature-dev",
        "git_sha": "0000000000000000000000000000000000000000",
        "ref": "main",
        "category": "研发",
        "homepage_url": "https://github.com/anthropics/claude-code",
    },
    {
        "name": "github-ops",
        "display_name": "GitHub Ops",
        "description": "GitHub CLI 包装 — issue/PR/release/branch 操作。",
        "source_type": "github",
        "source_repo": "anthropics/claude-code",
        "source_path": "plugins/github",
        "git_sha": "0000000000000000000000000000000000000000",
        "ref": "main",
        "category": "集成",
        "homepage_url": "https://github.com/anthropics/claude-code",
    },
]


async def upsert_plugin(db: AsyncSession, author_id: int, entry: dict) -> str:
    name = entry["name"]
    existing = (
        await db.execute(
            select(Resource).where(Resource.type == "plugin", Resource.name == name)
        )
    ).scalar_one_or_none()

    if existing:
        existing.display_name = entry["display_name"]
        existing.description = entry.get("description")
        spec = (
            await db.execute(select(PluginSpec).where(PluginSpec.resource_id == existing.id))
        ).scalar_one()
        action = "updated"
    else:
        existing = Resource(
            type="plugin",
            name=name,
            display_name=entry["display_name"],
            description=entry.get("description"),
            author_id=author_id,
            status="published",
            visibility="public",
            source="internal",
        )
        db.add(existing)
        await db.flush()
        spec = PluginSpec(resource_id=existing.id, source_type=entry["source_type"])
        db.add(spec)
        action = "inserted"

    spec.source_type = entry["source_type"]
    spec.source_repo = entry.get("source_repo")
    spec.source_path = entry.get("source_path")
    spec.git_sha = entry.get("git_sha")
    spec.ref = entry.get("ref")
    spec.category = entry.get("category")
    spec.homepage_url = entry.get("homepage_url")
    spec.note = entry.get("note")

    # try fetching plugin.json from GitHub (best-effort, skip on bogus SHA)
    if (
        spec.source_type == "github"
        and spec.source_repo
        and spec.git_sha
        and spec.git_sha != "0" * 40
    ):
        try:
            plugin_json_obj, components = await fetch_from_github(
                spec.source_repo, spec.source_path, spec.git_sha
            )
            if plugin_json_obj is not None:
                spec.plugin_json = json.dumps(plugin_json_obj)
            if components:
                spec.bundled_components_json = json.dumps([c.model_dump() for c in components])
        except Exception as e:
            print(f"  WARN: github fetch for {name} failed: {e}")

    await db.commit()
    return action


async def main() -> None:
    engine = create_async_engine(DB_URL)
    async with AsyncSession(engine) as db:
        from app.models.user import User

        admin = (
            await db.execute(select(User).where(User.role == "admin").limit(1))
        ).scalar_one_or_none()
        author_id = admin.id if admin else DEFAULT_AUTHOR_ID
        print(f"using author_id = {author_id} ({admin.name if admin else 'fallback'})")

        for entry in SEED:
            action = await upsert_plugin(db, author_id, entry)
            print(f"  [{action}] {entry['name']:22s} {entry['display_name']}")

        total = (
            await db.execute(select(Resource).where(Resource.type == "plugin"))
        ).scalars().all()
        print(f"\nseed done. total plugins in db: {len(total)}")


if __name__ == "__main__":
    asyncio.run(main())

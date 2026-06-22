"""Backfill upstream_marketplace_name/source for existing plugins.

For each plugin with source_type='github' and a source_repo, fetch the upstream
.claude-plugin/marketplace.json from the source repo's HEAD (using git clone, no
GitHub API calls). On success, save the marketplace name + source ref into
plugin_specs. On failure, log and flag Resource.status = 'draft'.

Run:  python scripts/backfill_upstream_marketplace.py
"""

from __future__ import annotations

import asyncio
import sys
from pathlib import Path

# allow `python scripts/...` from backend/
sys.path.insert(0, str(Path(__file__).parent.parent))

from sqlalchemy import select

from app.database import async_session
from app.models.resource import PluginSpec, Resource
from app.services.plugin_service import fetch_from_github


async def main() -> None:
    async with async_session() as db:
        rows = (
            await db.execute(
                select(Resource, PluginSpec)
                .join(PluginSpec, PluginSpec.resource_id == Resource.id)
                .where(Resource.type == "plugin")
            )
        ).all()

        print(f"Found {len(rows)} plugins to backfill")
        ok = 0
        failed: list[str] = []
        for resource, spec in rows:
            tag = f"  [{resource.id}] {resource.name}"
            if spec.upstream_marketplace_name:
                print(f"{tag} [skip] already filled: {spec.upstream_marketplace_name}")
                ok += 1
                continue
            if spec.source_type != "github" or not spec.source_repo or not spec.git_sha:
                print(f"{tag} [skip] not github-sourced or no SHA (source_type={spec.source_type})")
                failed.append(resource.name)
                resource.status = "draft"
                continue
            print(f"{tag} fetching {spec.source_repo} @ {spec.git_sha[:8]}...")
            _, _, mkt_meta = await fetch_from_github(
                spec.source_repo, spec.source_path, spec.git_sha
            )
            if mkt_meta:
                spec.upstream_marketplace_name = mkt_meta["name"]
                spec.upstream_marketplace_source = mkt_meta["source"]
                print(f"{tag} OK: {mkt_meta['name']} ({mkt_meta['source']})")
                ok += 1
            else:
                print(f"{tag} FAIL: no upstream marketplace.json — flagging draft")
                resource.status = "draft"
                failed.append(resource.name)

        await db.commit()
        print()
        print(f"Done. ok={ok}  failed={len(failed)}")
        if failed:
            print(f"  flagged as draft: {', '.join(failed)}")


if __name__ == "__main__":
    asyncio.run(main())

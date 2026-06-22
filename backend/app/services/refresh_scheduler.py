"""Background scheduler for auto-refreshing third-party skills."""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import async_session
from app.models.skill import Skill, SkillVersion
from app.services.audit_service import audit_files, has_danger_risks
from app.services.github_service import github_service
from app.services.storage_service import create_version_with_snapshot

logger = logging.getLogger(__name__)

try:
    import yaml  # type: ignore[import-untyped]
except ImportError:  # pragma: no cover
    yaml = None  # type: ignore[assignment]


def _parse_frontmatter(content: str) -> dict:
    if not content.startswith("---") or yaml is None:
        return {}
    parts = content.split("---", 2)
    if len(parts) < 3:
        return {}
    try:
        return yaml.safe_load(parts[1]) or {}
    except Exception:
        return {}


async def _refresh_one(db: AsyncSession, skill: Skill) -> str:
    """Refresh a single third-party skill. Returns status string."""
    try:
        bundle = await github_service.fetch_third_party_bundle(
            skill.github_owner, skill.github_repo_name
        )
        if bundle is None:
            logger.warning("Skill %s: source repo unavailable", skill.name)
            return "source_unavailable"

        new_hash = hashlib.sha256(bundle["skill_md"].encode("utf-8")).hexdigest()
        now = datetime.now(timezone.utc)

        if new_hash == skill.content_hash:
            skill.last_synced_at = now
            return "unchanged"

        # Content changed
        files = bundle["files"]
        score, risks = audit_files(files)
        fm = _parse_frontmatter(bundle["skill_md"])
        files_json_str = json.dumps(files, ensure_ascii=False)

        skill.files_json = files_json_str
        skill.content_hash = new_hash
        skill.last_synced_at = now
        skill.description = fm.get("description", skill.description)
        skill.github_skill_path = bundle["skill_md_path"]

        await create_version_with_snapshot(
            db,
            resource=skill,
            version=new_hash[:12],
            content_hash=new_hash,
            files=files,
            changelog="Auto-refresh from GitHub",
        )

        threshold = settings.third_party_audit_threshold
        if score < threshold or has_danger_risks(risks):
            skill.status = "pending_review"
            risk_summary = "; ".join(f"{r['file']}:{r['line']} {r['detail']}" for r in risks[:5])
            skill.review_comment = f"自动刷新检测到安全风险 (得分 {score}): {risk_summary}"
            logger.warning("Skill %s: flagged for review (score=%d)", skill.name, score)
            return "flagged"
        else:
            logger.info("Skill %s: updated (score=%d)", skill.name, score)
            return "updated"

    except Exception:
        logger.exception("Failed to refresh skill %s", skill.name)
        return "error"


async def refresh_all_third_party() -> dict:
    """Refresh all published third-party skills."""
    async with async_session() as db:
        result = await db.execute(
            select(Skill).where(
                Skill.source == "third_party",
                Skill.status == "published",
            )
        )
        skills = list(result.scalars().all())

        stats = {"total": len(skills), "unchanged": 0, "updated": 0, "flagged": 0, "error": 0}

        for skill in skills:
            status = await _refresh_one(db, skill)
            if status in stats:
                stats[status] += 1
            elif status == "source_unavailable":
                stats["error"] += 1

            await db.commit()
            # Rate limit: 2s between requests to avoid GitHub API limits
            await asyncio.sleep(2)

        logger.info("Third-party refresh complete: %s", stats)
        return stats


async def scheduler_loop():
    """Background loop that runs refresh every N days."""
    interval_seconds = settings.third_party_refresh_days * 86400

    while True:
        await asyncio.sleep(interval_seconds)
        try:
            await refresh_all_third_party()
        except Exception:
            logger.exception("Scheduler refresh_all_third_party failed")

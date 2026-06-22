"""GitHub webhook handler for automatic skill sync on push to main."""

from __future__ import annotations

import hashlib
import json
import logging

from fastapi import APIRouter, Depends, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models.skill import Skill, SkillVersion
from app.services.github_service import github_service, GitHubService
from app.services.storage_service import create_version_with_snapshot

logger = logging.getLogger(__name__)

router = APIRouter(tags=["webhooks"])


@router.post("/api/webhooks/github")
async def github_webhook(
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """Handle GitHub push events on main to auto-sync changed skills."""
    body = await request.json()

    # Only process push events to main
    event = request.headers.get("X-GitHub-Event", "push")
    ref = body.get("ref", "")
    if event != "push" or ref != "refs/heads/main":
        return {"skipped": True, "reason": f"Ignored event={event} ref={ref}"}

    # Collect affected skill directories from commits
    affected_skills: set[str] = set()
    for commit in body.get("commits", []):
        for file_path in commit.get("added", []) + commit.get("modified", []):
            # First path segment is the skill directory name
            parts = file_path.split("/", 1)
            if len(parts) >= 2:
                affected_skills.add(parts[0])

    if not affected_skills:
        return {"processed": [], "reason": "No skill directories affected"}

    processed: list[str] = []

    for skill_name in affected_skills:
        try:
            skill_md = await github_service.get_file_content(f"{skill_name}/SKILL.md")
            if skill_md is None:
                logger.debug("No SKILL.md found for %s, skipping", skill_name)
                continue

            fm = GitHubService._parse_frontmatter(skill_md)
            metadata = fm.get("metadata", {}) or {}
            description = fm.get("description", "")
            version = metadata.get("version", "0.0.0")
            content_hash = hashlib.sha256(skill_md.encode("utf-8")).hexdigest()

            result = await db.execute(select(Skill).where(Skill.name == skill_name))
            existing = result.scalar_one_or_none()

            if existing:
                if existing.content_hash == content_hash:
                    continue
                existing.description = description
                existing.content_hash = content_hash
                existing.files_json = json.dumps({"SKILL.md": skill_md}, ensure_ascii=False)
                await db.flush()

                await create_version_with_snapshot(
                    db,
                    resource=existing,
                    version=version,
                    content_hash=content_hash,
                    files={"SKILL.md": skill_md},
                    changelog="GitHub webhook sync",
                )
            else:
                skill = Skill(
                    name=skill_name,
                    display_name=fm.get("name", skill_name),
                    description=description,
                    author_id=0,
                    content_hash=content_hash,
                    files_json=json.dumps({"SKILL.md": skill_md}, ensure_ascii=False),
                    status="published",
                    visibility="public",
                )
                db.add(skill)
                await db.flush()

                await create_version_with_snapshot(
                    db,
                    resource=skill,
                    version=version,
                    content_hash=content_hash,
                    files={"SKILL.md": skill_md},
                    changelog="Initial webhook sync",
                )

            processed.append(skill_name)
        except Exception as e:
            logger.error("Webhook: failed to process skill %s: %s", skill_name, e)

    if processed:
        await db.commit()

    return {"processed": processed}

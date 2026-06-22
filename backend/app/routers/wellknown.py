"""Well-Known agent-skills index & skill zip download endpoints."""

from __future__ import annotations

import io
import json
import zipfile

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.middleware.auth import get_current_user, get_optional_user
from app.models.skill import Skill
from app.services.skill_service import SkillService

router = APIRouter(tags=["well-known"])


# ── GET /.well-known/agent-skills/index.json ─────────────────────────

@router.get("/.well-known/agent-skills/index.json")
async def wellknown_index(db: AsyncSession = Depends(get_db)):
    """Public Well-Known protocol: list all published skills."""
    result = await db.execute(
        select(Skill.name, Skill.description, Skill.content_hash)
        .where(Skill.status == "published")
        .order_by(Skill.name)
    )
    rows = result.all()

    skills = []
    for row in rows:
        skills.append({
            "name": row.name,
            "description": row.description or "",
            "version": "1.0.0",  # TODO: read latest SkillVersion
        })

    return {
        "version": "1.0",
        "provider": "skills-hub",
        "skills": skills,
    }


# ── GET /api/skills/{name}/download ──────────────────────────────────

@router.get("/api/skills/{name}/download")
async def download_skill(
    name: str,
    current_user: dict | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    """Download a skill as a zip package (public)."""
    service = SkillService(db)
    skill = await service.get_skill(name)
    if not skill:
        raise HTTPException(status_code=404, detail=f"Skill '{name}' not found")
    if not skill.files_json:
        raise HTTPException(status_code=404, detail="Skill has no uploaded files")

    try:
        files: dict[str, str] = json.loads(skill.files_json)
    except (json.JSONDecodeError, TypeError):
        raise HTTPException(status_code=500, detail="Corrupted files_json data")

    # build zip in memory
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for path, content in files.items():
            zf.writestr(path, content)
    buf.seek(0)

    # increment download_count
    skill.download_count = (skill.download_count or 0) + 1
    await db.commit()

    return StreamingResponse(
        buf,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{name}.zip"'},
    )

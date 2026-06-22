"""Third-party GitHub skill submission endpoints."""

from __future__ import annotations

import hashlib
import json
import logging
import re
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.middleware.auth import get_current_user, require_admin
from app.models.skill import Skill, SkillVersion
from app.schemas.skill import SkillResponse
from app.services.audit_service import audit_files, has_danger_risks
from app.services.github_service import github_service
from app.services.skill_service import SkillService
from app.services.storage_service import create_version_with_snapshot

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/skills", tags=["third-party"])

_NAME_RE = re.compile(r"^[a-z0-9][a-z0-9-]*[a-z0-9]$")

try:
    import yaml  # type: ignore[import-untyped]
except ImportError:  # pragma: no cover
    yaml = None  # type: ignore[assignment]


# ── URL parsing ────────────────────────────────────────────────────────

# Matches:
#   https://github.com/owner/repo
#   https://github.com/owner/repo/tree/main/path/to/skill
#   https://github.com/owner/repo/blob/main/path/to/SKILL.md
_GITHUB_URL_RE = re.compile(
    r"^https://github\.com/"
    r"([a-zA-Z0-9_.-]+)/"        # owner
    r"([a-zA-Z0-9_.-]+?)"        # repo
    r"(?:\.git)?"
    r"(?:/(?:tree|blob)/[^/]+/(.+))?"  # optional /tree|blob/branch/path
    r"/?$"
)


def _parse_github_url(url: str) -> tuple[str, str, str | None]:
    """Extract (owner, repo, skill_path) from a GitHub URL.
    skill_path is None for bare repo URLs, or the sub-path for tree/blob URLs.
    """
    m = _GITHUB_URL_RE.match(url.strip())
    if not m:
        raise HTTPException(
            status_code=422,
            detail="GitHub URL 格式错误，支持：\n"
            "  https://github.com/owner/repo\n"
            "  https://github.com/owner/repo/tree/main/path/to/skill\n"
            "  https://github.com/owner/repo/blob/main/path/to/SKILL.md",
        )
    return m.group(1), m.group(2), m.group(3)


def _parse_frontmatter(content: str) -> dict:
    if not content.startswith("---"):
        return {}
    parts = content.split("---", 2)
    if len(parts) < 3 or yaml is None:
        return {}
    try:
        return yaml.safe_load(parts[1]) or {}
    except Exception:
        return {}


# ── Request / Response models ──────────────────────────────────────────

class ScanRequest(BaseModel):
    github_url: str


class SkillEntry(BaseModel):
    name: str
    description: str
    skill_md_path: str
    dir_path: str


class ScanResponse(BaseModel):
    github_owner: str
    github_repo: str
    skills: list[SkillEntry]
    total: int


class PreviewRequest(BaseModel):
    github_url: str
    skill_path: str | None = None  # explicit path within repo


class PreviewResponse(BaseModel):
    name: str
    description: str
    skill_md_content: str
    files: dict[str, str]
    content_hash: str
    audit_score: int
    audit_risks: list[dict]
    github_owner: str
    github_repo: str
    skill_md_path: str


class SubmitRequest(BaseModel):
    github_url: str
    skill_path: str | None = None
    tags: list[str] = []
    visibility: str = "public"
    display_name: str | None = None
    description_zh: str | None = None
    visible_dept_ids: list[int] | None = None


# ── POST /api/skills/scan-github ───────────────────────────────────────

@router.post("/scan-github", response_model=ScanResponse)
async def scan_github_repo(
    body: ScanRequest,
    current_user: dict = Depends(get_current_user),
):
    """Scan a GitHub repo for all SKILL.md files. Returns the list for user to pick."""
    owner, repo, url_path = _parse_github_url(body.github_url)

    # If the URL already points to a specific path, just validate it exists
    if url_path:
        bundle = await github_service.fetch_third_party_bundle(owner, repo, skill_path=url_path)
        if bundle is None:
            raise HTTPException(status_code=404, detail=f"在指定路径 {url_path} 下未找到 SKILL.md")
        fm = _parse_frontmatter(bundle["skill_md"])
        skill_md_path = bundle["skill_md_path"]
        dir_path = skill_md_path.rsplit("/SKILL.md", 1)[0] if "/" in skill_md_path else ""
        return ScanResponse(
            github_owner=owner,
            github_repo=repo,
            skills=[SkillEntry(
                name=fm.get("name", repo),
                description=fm.get("description", ""),
                skill_md_path=skill_md_path,
                dir_path=dir_path,
            )],
            total=1,
        )

    # Scan the whole repo
    found = await github_service.scan_third_party_skills(owner, repo)
    if not found:
        raise HTTPException(
            status_code=404,
            detail=f"在 {owner}/{repo} 中未找到任何 SKILL.md 文件",
        )

    return ScanResponse(
        github_owner=owner,
        github_repo=repo,
        skills=[SkillEntry(**s) for s in found],
        total=len(found),
    )


# ── POST /api/skills/preview-github ────────────────────────────────────

@router.post("/preview-github", response_model=PreviewResponse)
async def preview_github_skill(
    body: PreviewRequest,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Preview a specific skill from a GitHub repo."""
    owner, repo, url_path = _parse_github_url(body.github_url)
    # Prefer explicit skill_path from body, fallback to URL path
    skill_path = body.skill_path or url_path

    # Fetch bundle
    bundle = await github_service.fetch_third_party_bundle(owner, repo, skill_path=skill_path)
    if bundle is None:
        raise HTTPException(
            status_code=404,
            detail=f"在 {owner}/{repo} 中未找到 SKILL.md" +
            (f"（路径: {skill_path}）" if skill_path else ""),
        )

    # Parse frontmatter
    fm = _parse_frontmatter(bundle["skill_md"])
    name = fm.get("name", "")
    description = fm.get("description", "")

    if not name:
        raise HTTPException(status_code=422, detail="SKILL.md 缺少必填字段 name")
    if not _NAME_RE.match(name) or len(name) < 2 or len(name) > 64:
        raise HTTPException(
            status_code=422,
            detail="name 格式错误：只允许小写字母、数字和连字符，2-64 字符",
        )
    if not description or not description.strip():
        raise HTTPException(status_code=422, detail="SKILL.md 缺少必填字段 description")

    # Check name collision
    name_exists = await db.execute(select(Skill).where(Skill.name == name))
    if name_exists.scalar_one_or_none():
        raise HTTPException(status_code=409, detail=f"技能名 '{name}' 已被占用")

    # Security audit
    score, risks = audit_files(bundle["files"])
    content_hash = hashlib.sha256(bundle["skill_md"].encode("utf-8")).hexdigest()

    return PreviewResponse(
        name=name,
        description=description,
        skill_md_content=bundle["skill_md"],
        files=bundle["files"],
        content_hash=content_hash,
        audit_score=score,
        audit_risks=risks,
        github_owner=owner,
        github_repo=repo,
        skill_md_path=bundle["skill_md_path"],
    )


# ── POST /api/skills/submit-github ─────────────────────────────────────

@router.post("/submit-github", response_model=SkillResponse, status_code=201)
async def submit_github_skill(
    body: SubmitRequest,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Submit a third-party GitHub skill for review."""
    owner, repo, url_path = _parse_github_url(body.github_url)
    skill_path = body.skill_path or url_path

    # Fetch bundle
    bundle = await github_service.fetch_third_party_bundle(owner, repo, skill_path=skill_path)
    if bundle is None:
        raise HTTPException(status_code=404, detail=f"在 {owner}/{repo} 中未找到 SKILL.md")

    skill_md = bundle["skill_md"]
    fm = _parse_frontmatter(skill_md)
    files = bundle["files"]
    skill_md_path = bundle["skill_md_path"]
    content_hash = hashlib.sha256(skill_md.encode("utf-8")).hexdigest()

    # Validate frontmatter
    name = fm.get("name", "")
    description = fm.get("description", "")
    if not name or not _NAME_RE.match(name) or len(name) < 2 or len(name) > 64:
        raise HTTPException(status_code=422, detail=f"SKILL.md name 字段无效: '{name}'")
    if not description or not description.strip():
        raise HTTPException(status_code=422, detail="SKILL.md 缺少 description")

    # Check name collision
    name_exists = await db.execute(select(Skill).where(Skill.name == name))
    if name_exists.scalar_one_or_none():
        raise HTTPException(status_code=409, detail=f"技能名 '{name}' 已被占用")

    # Security audit
    score, risks = audit_files(files)

    # Create Skill record
    now = datetime.now(timezone.utc)
    service = SkillService(db)
    display_name = (body.display_name or "").strip() or fm.get("display_name", name)
    description_zh_clean = (body.description_zh or "").strip() or None
    if description_zh_clean and len(description_zh_clean) > 300:
        raise HTTPException(status_code=422, detail="description_zh 最多 300 字")
    files_json_str = json.dumps(files, ensure_ascii=False)

    skill = Skill(
        name=name,
        display_name=display_name,
        description=description,
        description_zh=description_zh_clean,
        author_id=current_user["sub"],
        files_json=files_json_str,
        content_hash=content_hash,
        visibility=body.visibility,
        status="pending_review",
        source="third_party",
        github_owner=owner,
        github_repo_name=repo,
        github_skill_path=skill_md_path,
        last_synced_at=now,
    )
    db.add(skill)
    await db.flush()

    # Tags
    tag_list = [t.strip() for t in body.tags if t.strip()]
    if tag_list:
        await service._sync_tags(skill.id, tag_list)

    # Version record
    await create_version_with_snapshot(
        db,
        resource=skill,
        version=content_hash[:12],
        content_hash=content_hash,
        files=files,
        author_id=current_user["sub"],
        changelog="Initial import from GitHub",
    )
    await db.commit()
    await db.refresh(skill)

    tags = await service.get_skill_tags(skill.id)
    resp = SkillResponse.model_validate(skill)
    resp.tags = tags
    return resp


# ── POST /api/skills/{name}/refresh ─────────────────────────────────────

@router.post("/{name}/refresh")
async def refresh_third_party_skill(
    name: str,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Refresh a third-party skill from its source GitHub repo."""
    result = await db.execute(select(Skill).where(Skill.name == name))
    skill = result.scalar_one_or_none()
    if not skill:
        raise HTTPException(status_code=404, detail="技能不存在")
    if skill.source != "third_party":
        raise HTTPException(status_code=400, detail="只有第三方技能支持刷新")

    # Permission: submitter or admin
    is_admin = current_user.get("role") in ("admin", "super_admin")
    is_submitter = current_user["sub"] == skill.author_id
    if not is_admin and not is_submitter:
        raise HTTPException(status_code=403, detail="只有提交者或管理员可以刷新")

    # Fetch latest from GitHub, using stored path
    bundle = await github_service.fetch_third_party_bundle(
        skill.github_owner, skill.github_repo_name, skill_path=skill.github_skill_path
    )
    if bundle is None:
        raise HTTPException(
            status_code=404,
            detail=f"源仓库 {skill.github_owner}/{skill.github_repo_name} 中未找到 SKILL.md，可能已被删除",
        )

    new_hash = hashlib.sha256(bundle["skill_md"].encode("utf-8")).hexdigest()
    now = datetime.now(timezone.utc)

    if new_hash == skill.content_hash:
        skill.last_synced_at = now
        await db.commit()
        return {"updated": False, "status": skill.status, "message": "内容未变化"}

    # Content changed — audit
    files = bundle["files"]
    score, risks = audit_files(files)
    threshold = settings.third_party_audit_threshold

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
        author_id=current_user["sub"],
        changelog="Auto-refresh from GitHub",
    )

    if score < threshold or has_danger_risks(risks):
        skill.status = "pending_review"
        risk_summary = "; ".join(f"{r['file']}:{r['line']} {r['detail']}" for r in risks[:5])
        skill.review_comment = f"自动刷新检测到安全风险 (得分 {score}): {risk_summary}"
        await db.commit()
        return {
            "updated": True,
            "status": "pending_review",
            "audit_score": score,
            "risks": risks,
            "message": "内容已更新，但检测到安全风险，已转为待审核",
        }
    else:
        await db.commit()
        return {
            "updated": True,
            "status": skill.status,
            "audit_score": score,
            "message": "内容已更新",
        }

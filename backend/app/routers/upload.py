"""Skill zip upload & security audit endpoints."""

from __future__ import annotations

import io
import json
import logging
import re
import zipfile

from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.middleware.auth import get_current_user
from app.models.skill import Skill, SkillVersion
from app.schemas.skill import SkillResponse
from app.services.audit_service import audit_files
from app.services.storage_service import create_version_with_snapshot
from app.services.github_service import github_service
from app.services.skill_service import SkillService
from app.services.visibility_service import (
    get_resource_dept_ids,
    set_resource_dept_scope,
)

logger = logging.getLogger(__name__)

try:
    import yaml  # type: ignore[import-untyped]
except ImportError:  # pragma: no cover
    yaml = None  # type: ignore[assignment]

try:
    from packaging.version import Version as PkgVersion  # type: ignore[import-untyped]
except ImportError:  # pragma: no cover
    PkgVersion = None  # type: ignore[assignment]

router = APIRouter(prefix="/api/skills", tags=["upload"])

# ── helpers ──────────────────────────────────────────────────────────

_NAME_RE = re.compile(r"^[a-z0-9][a-z0-9-]*[a-z0-9]$")
_MAX_ZIP_SIZE = 10 * 1024 * 1024  # 10 MB


def _find_skill_md(zf: zipfile.ZipFile) -> str | None:
    """Return the path of SKILL.md inside the zip (root or single sub-dir)."""
    names = zf.namelist()

    # 1. root-level SKILL.md
    if "SKILL.md" in names:
        return "SKILL.md"

    # 2. single sub-directory containing SKILL.md
    top_dirs = {n.split("/")[0] for n in names if "/" in n}
    if len(top_dirs) == 1:
        subdir = top_dirs.pop()
        candidate = f"{subdir}/SKILL.md"
        if candidate in names:
            return candidate

    return None


def _parse_frontmatter(content: str) -> dict:
    """Extract YAML frontmatter from a Markdown file."""
    if not content.startswith("---"):
        return {}
    parts = content.split("---", 2)
    if len(parts) < 3:
        return {}
    fm_text = parts[1]
    if yaml is None:
        raise HTTPException(status_code=500, detail="Server missing PyYAML dependency")
    try:
        return yaml.safe_load(fm_text) or {}
    except yaml.YAMLError:
        raise HTTPException(status_code=422, detail="Invalid YAML frontmatter in SKILL.md")


def _rebuild_skill_md(content: str, fm: dict) -> str:
    """Rebuild SKILL.md with updated frontmatter while preserving body."""
    if yaml is None:
        raise HTTPException(status_code=500, detail="Server missing PyYAML dependency")

    # Split original content to get the body part after frontmatter
    if content.startswith("---"):
        parts = content.split("---", 2)
        body = parts[2] if len(parts) >= 3 else ""
    else:
        body = content

    fm_str = yaml.dump(fm, default_flow_style=False, allow_unicode=True, sort_keys=False)
    return f"---\n{fm_str}---{body}"


def _version_gt(new_ver: str, current_ver: str) -> bool:
    """Return True if new_ver > current_ver."""
    if PkgVersion is not None:
        try:
            return PkgVersion(new_ver) > PkgVersion(current_ver)
        except Exception:
            pass
    # Fallback: simple string compare
    return new_ver > current_ver


def _read_all_files(zf: zipfile.ZipFile) -> dict[str, str]:
    """Read every file in the zip into a {path: content} dict (text only).
    Strips the top-level directory prefix if all files share one."""
    raw: dict[str, str] = {}
    for info in zf.infolist():
        if info.is_dir():
            continue
        try:
            raw[info.filename] = zf.read(info.filename).decode("utf-8")
        except UnicodeDecodeError:
            raw[info.filename] = "<binary>"

    # Detect single top-level directory and strip it
    top_dirs = {k.split("/")[0] for k in raw if "/" in k}
    if len(top_dirs) == 1:
        prefix = top_dirs.pop() + "/"
        return {k[len(prefix):] if k.startswith(prefix) else k: v for k, v in raw.items()}
    return raw


# ── POST /api/skills/upload ──────────────────────────────────────────

@router.post("/upload", response_model=SkillResponse, status_code=201)
async def upload_skill(
    file: UploadFile = File(...),
    version: str = Form(...),
    tags: str = Form(""),
    visibility: str = Form("public"),
    visible_dept_ids: str = Form("", description="逗号分隔的 department.id 列表;空 = public"),
    changelog: str = Form(""),
    description_zh: str = Form(""),
    display_name: str = Form(""),
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    # ── read & validate zip ──
    raw = await file.read()
    if len(raw) > _MAX_ZIP_SIZE:
        raise HTTPException(status_code=413, detail="Zip file exceeds 10 MB limit")
    if not file.filename or not file.filename.endswith(".zip"):
        raise HTTPException(status_code=422, detail="Only .zip files are accepted")

    try:
        zf = zipfile.ZipFile(io.BytesIO(raw))
    except zipfile.BadZipFile:
        raise HTTPException(status_code=422, detail="Invalid zip file")

    # 中文描述长度上限 300 字
    description_zh_clean: str | None = description_zh.strip() if description_zh else None
    if description_zh_clean and len(description_zh_clean) > 300:
        raise HTTPException(status_code=422, detail="description_zh 最多 300 字")

    # 前端传的展示名称(中文),优先用它;空则 fallback 到 SKILL.md frontmatter
    display_name_clean: str | None = display_name.strip() if display_name else None

    # ── locate & parse SKILL.md ──
    skill_md_path = _find_skill_md(zf)
    if skill_md_path is None:
        raise HTTPException(status_code=422, detail="SKILL.md not found in zip (root or single sub-directory)")

    skill_md_content = zf.read(skill_md_path).decode("utf-8")
    fm = _parse_frontmatter(skill_md_content)

    name: str = fm.get("name", "")
    description: str = fm.get("description", "")

    if not name or not _NAME_RE.match(name):
        raise HTTPException(
            status_code=422,
            detail=f"Invalid skill name '{name}'. Must match /^[a-z0-9][a-z0-9-]*[a-z0-9]$/",
        )
    if not description.strip():
        raise HTTPException(status_code=422, detail="description in SKILL.md frontmatter must not be empty")

    # ── inject metadata.version and metadata.author into frontmatter ──
    author_name = current_user.get("name", "unknown")
    if "metadata" not in fm or not isinstance(fm.get("metadata"), dict):
        fm["metadata"] = {}
    fm["metadata"]["version"] = version
    fm["metadata"]["author"] = author_name

    # Rebuild SKILL.md content with updated frontmatter
    skill_md_content = _rebuild_skill_md(skill_md_content, fm)

    # ── serialize files (with updated SKILL.md) ──
    all_files = _read_all_files(zf)
    # Use normalized key (SKILL.md, not subdir/SKILL.md)
    all_files["SKILL.md"] = skill_md_content
    files_json_str = json.dumps(all_files, ensure_ascii=False)
    content_hash = SkillService.compute_hash(files_json_str)

    # ── parse tags ──
    tag_list = [t.strip() for t in tags.split(",") if t.strip()] if tags else []

    # ── 自动识别可见部门:发布人祖先链(L3 自身 + L2 + L1),忽略表单传值 ──
    from app.services.visibility_service import resolve_user_dept_ids
    dept_id_list = await resolve_user_dept_ids(db, current_user)

    # ── create or update skill ──
    service = SkillService(db)
    existing = await service.get_skill(name)

    if existing:
        # only the same author can update
        if existing.author_id != current_user["sub"]:
            raise HTTPException(status_code=403, detail="Only the original author can update this skill")

        # ── update 必须填本次版本说明 ──
        changelog_clean = changelog.strip() if changelog else ""
        if not changelog_clean:
            raise HTTPException(
                status_code=422,
                detail="更新已有技能必须填写本次版本说明(简单写一下改了什么)",
            )

        # ── version validation: new version must be greater than current max ──
        max_ver_result = await db.execute(
            select(SkillVersion.version)
            .where(SkillVersion.skill_id == existing.id)
            .order_by(SkillVersion.created_at.desc())
            .limit(1)
        )
        current_max_ver = max_ver_result.scalar_one_or_none()
        if current_max_ver and not _version_gt(version, current_max_ver):
            raise HTTPException(
                status_code=400,
                detail=f"版本号必须大于当前版本 {current_max_ver}",
            )

        existing.description = description
        existing.display_name = display_name_clean or fm.get("display_name", name)
        existing.files_json = files_json_str
        existing.content_hash = content_hash
        existing.visibility = visibility
        existing.status = "pending_review"
        if description_zh_clean is not None:
            existing.description_zh = description_zh_clean
        await db.flush()

        # 部门可见范围 (空 = public,非空 = restricted,会覆盖 visibility 字段)
        await set_resource_dept_scope(db, existing, dept_id_list)

        # sync tags
        if tag_list:
            await service._sync_tags(existing.id, tag_list)

        # ── (可选)同步推到 GitHub,拿 commit SHA ──
        commit_sha = await _maybe_push_to_github(
            skill_name=name,
            version=version,
            files_dict=all_files,
            author_name=author_name,
            changelog=changelog_clean,
        )

        # add version record + snapshot to disk + point Resource.current_version_id
        await create_version_with_snapshot(
            db,
            resource=existing,
            version=version,
            content_hash=content_hash,
            files=all_files,
            author_id=current_user["sub"],
            git_commit_sha=commit_sha,
            changelog=changelog_clean,
        )
        await db.commit()
        await db.refresh(existing)

        resp_tags = await service.get_skill_tags(existing.id)
        resp = SkillResponse.model_validate(existing)
        resp.tags = resp_tags
        resp.visible_dept_ids = await get_resource_dept_ids(db, existing.id)
        return resp
    else:
        # create new skill — 首次发布,changelog 可选
        changelog_clean = changelog.strip() if changelog else None

        display_name_val = display_name_clean or fm.get("display_name", name)
        skill = Skill(
            name=name,
            display_name=display_name_val,
            description=description,
            description_zh=description_zh_clean,
            author_id=current_user["sub"],
            files_json=files_json_str,
            content_hash=content_hash,
            visibility=visibility,
            status="pending_review",
        )
        db.add(skill)
        await db.flush()

        # 部门可见范围
        await set_resource_dept_scope(db, skill, dept_id_list)

        if tag_list:
            await service._sync_tags(skill.id, tag_list)

        commit_sha = await _maybe_push_to_github(
            skill_name=name,
            version=version,
            files_dict=all_files,
            author_name=author_name,
            changelog=changelog_clean,
        )

        ver = await create_version_with_snapshot(
            db,
            resource=skill,
            version=version,
            content_hash=content_hash,
            files=all_files,
            author_id=current_user["sub"],
            git_commit_sha=commit_sha,
            changelog=changelog_clean,
        )
        await db.commit()
        await db.refresh(skill)

        resp_tags = await service.get_skill_tags(skill.id)
        resp = SkillResponse.model_validate(skill)
        resp.tags = resp_tags
        resp.visible_dept_ids = await get_resource_dept_ids(db, skill.id)
        return resp


async def _maybe_push_to_github(
    *,
    skill_name: str,
    version: str,
    files_dict: dict[str, str],
    author_name: str,
    changelog: str | None,
) -> str | None:
    """If the push flag is on, sync files to hct-skills and return commit SHA.
    Off / failure → return None so the version row still gets recorded without SHA."""
    if not settings.skills_github_push_enabled:
        return None
    try:
        _, sha = await github_service.push_skill_to_branch(
            skill_name=skill_name,
            version=version,
            files_dict=files_dict,
            author_name=author_name,
            changelog=changelog,
        )
        return sha
    except Exception as e:
        # Don't fail the whole upload because GitHub push failed — the version
        # row is still useful as a local audit trail. Operators see the error
        # in logs and can re-push later.
        logger.error("Skill %s push to GitHub failed: %s", skill_name, e)
        return None


# ── POST /api/skills/audit ───────────────────────────────────────────


@router.post("/audit")
async def audit_skill(body: dict):
    """Basic static security audit for skill file contents."""
    files: dict[str, str] | None = body.get("files")
    if not files or not isinstance(files, dict):
        raise HTTPException(status_code=422, detail="body.files must be a non-empty dict of {filename: content}")

    score, risks = audit_files(files)
    return {"score": score, "risks": risks}

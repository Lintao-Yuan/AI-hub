from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
import json as _json

from app.config import settings
from app.database import get_db
from app.middleware.auth import get_current_user, get_optional_user
from app.models.skill import SkillVersion
from app.models.user import User
from app.schemas.skill import (
    ManifestResponse,
    RollbackRequest,
    SkillContentResponse,
    SkillCreateRequest,
    SkillListResponse,
    SkillResponse,
    SkillVersionItem,
    SkillVersionListResponse,
    YankRequest,
)
from app.services.github_service import github_service
from app.services.skill_service import SkillService
from app.services.visibility_service import (
    get_resources_dept_ids_map,
    resolve_browse_dept_ids,
    resolve_user_dept_ids,
    set_resource_dept_scope,
)

router = APIRouter(prefix="/api/skills", tags=["skills"])


async def _fill_author_names(db: AsyncSession, items: list[SkillResponse]) -> None:
    """Batch-fill author_name for a list of SkillResponse objects."""
    author_ids = {r.author_id for r in items if r.author_id}
    if not author_ids:
        return
    result = await db.execute(select(User.id, User.name).where(User.id.in_(author_ids)))
    name_map = {row.id: row.name for row in result.all()}
    for r in items:
        r.author_name = name_map.get(r.author_id)


async def _fill_visible_depts(db: AsyncSession, items: list[SkillResponse]) -> None:
    """Batch-fill visible_dept_ids for a list of SkillResponse objects."""
    ids = [r.id for r in items]
    dept_map = await get_resources_dept_ids_map(db, ids)
    for r in items:
        r.visible_dept_ids = dept_map.get(r.id, [])


@router.get("", response_model=SkillListResponse)
async def list_skills(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    limit: int | None = Query(None, ge=1, le=100),
    offset: int | None = Query(None, ge=0),
    tag: str | None = Query(None),
    category: str | None = Query(None),
    q: str | None = Query(None),
    source: str | None = Query(None),
    view: str = Query("mine", pattern="^(mine|all)$",
                      description="mine=只显示 public+我部门;all=全平台视图"),
    dept_id: int | None = Query(None, description="view=mine 时按指定一级部门过滤;不填则用用户自身部门"),
    current_user: dict | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    if limit is not None:
        actual_page_size = limit
        actual_page = (offset or 0) // limit + 1
    else:
        actual_page_size = page_size
        actual_page = page

    service = SkillService(db)
    if dept_id is not None:
        user_dept_ids = await resolve_browse_dept_ids(db, dept_id)
    else:
        user_dept_ids = await resolve_user_dept_ids(db, current_user)
    if q:
        skills, total = await service.search_skills(
            q=q, page=actual_page, page_size=actual_page_size,
            user_dept_ids=user_dept_ids, view=view,
        )
    else:
        skills, total = await service.list_skills(
            page=actual_page, page_size=actual_page_size,
            tag=tag, category=category, source=source,
            user_dept_ids=user_dept_ids, view=view,
        )

    items = []
    for skill in skills:
        tags = await service.get_skill_tags(skill.id)
        resp = SkillResponse.model_validate(skill)
        resp.tags = tags
        items.append(resp)

    await _fill_author_names(db, items)
    await _fill_visible_depts(db, items)
    return SkillListResponse(items=items, total=total, page=page, page_size=page_size)


@router.get("/search", response_model=SkillListResponse)
async def search_skills(
    q: str = Query(..., min_length=1),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    view: str = Query("mine", pattern="^(mine|all)$"),
    dept_id: int | None = Query(None),
    current_user: dict | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    service = SkillService(db)
    if dept_id is not None:
        user_dept_ids = await resolve_browse_dept_ids(db, dept_id)
    else:
        user_dept_ids = await resolve_user_dept_ids(db, current_user)
    skills, total = await service.search_skills(
        q=q, page=page, page_size=page_size, user_dept_ids=user_dept_ids, view=view,
    )
    items = []
    for skill in skills:
        tags = await service.get_skill_tags(skill.id)
        resp = SkillResponse.model_validate(skill)
        resp.tags = tags
        items.append(resp)
    await _fill_author_names(db, items)
    await _fill_visible_depts(db, items)
    return SkillListResponse(items=items, total=total, page=page, page_size=page_size)


@router.get("/manifest", response_model=ManifestResponse)
async def get_manifest(
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    service = SkillService(db)
    skills_map = await service.get_manifest()
    return ManifestResponse(skills=skills_map)


@router.get("/{name}/versions", response_model=SkillVersionListResponse)
async def list_skill_versions(
    name: str,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """列出某 Skill 的所有版本(含 yank 状态),用于后台版本历史页和前端版本下拉。

    非管理员、非作者用户看不到已 yanked 的版本(P2#8)。
    """
    service = SkillService(db)
    skill = await service.get_skill(name)
    if not skill:
        raise HTTPException(status_code=404, detail="Skill 不存在")

    can_see_yanked = (
        current_user.get("role") in ("admin", "super_admin")
        or current_user.get("sub") == skill.author_id
    )

    query = select(SkillVersion).where(SkillVersion.resource_id == skill.id)
    if not can_see_yanked:
        query = query.where(SkillVersion.is_yanked.is_(False))

    result = await db.execute(query.order_by(SkillVersion.created_at.desc(), SkillVersion.id.desc()))
    versions = list(result.scalars().all())
    items = [
        SkillVersionItem(
            id=v.id,
            version=v.version,
            content_hash=v.content_hash,
            git_commit_sha=v.git_commit_sha,
            changelog=v.changelog,
            author_id=v.author_id,
            is_yanked=v.is_yanked,
            is_current=(v.id == skill.current_version_id),
            created_at=v.created_at,
        )
        for v in versions
    ]
    return SkillVersionListResponse(
        items=items, current_version_id=skill.current_version_id
    )


@router.post("", response_model=SkillResponse, status_code=201)
async def create_skill(
    body: SkillCreateRequest,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    service = SkillService(db)
    existing = await service.get_skill(body.name)
    if existing:
        raise HTTPException(status_code=409, detail=f"Skill '{body.name}' already exists")

    skill = await service.create_skill(
        author_id=current_user["sub"],
        name=body.name,
        display_name=body.display_name,
        description=body.description,
        description_zh=body.description_zh,
        github_path=body.github_path,
        tags=body.tags,
    )
    tags = await service.get_skill_tags(skill.id)
    resp = SkillResponse.model_validate(skill)
    resp.tags = tags
    return resp


@router.post("/{name}/submit", response_model=SkillResponse)
async def submit_skill_for_review(
    name: str,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    service = SkillService(db)
    try:
        skill = await service.submit_for_review(name, current_user["sub"])
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except PermissionError as e:
        raise HTTPException(status_code=403, detail=str(e))
    tags = await service.get_skill_tags(skill.id)
    resp = SkillResponse.model_validate(skill)
    resp.tags = tags
    return resp


@router.get("/{name}", response_model=SkillResponse)
async def get_skill(
    name: str,
    current_user: dict | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    service = SkillService(db)
    skill = await service.get_skill(name)
    if not skill:
        raise HTTPException(status_code=404, detail=f"Skill '{name}' not found")
    tags = await service.get_skill_tags(skill.id)
    resp = SkillResponse.model_validate(skill)
    resp.tags = tags
    await _fill_author_names(db, [resp])
    await _fill_visible_depts(db, [resp])
    return resp


@router.get("/{name}/content", response_model=SkillContentResponse)
async def get_skill_content(
    name: str,
    current_user: dict | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    service = SkillService(db)
    skill = await service.get_skill(name)
    if not skill:
        raise HTTPException(status_code=404, detail=f"Skill '{name}' not found")

    # 取当前版本号(由 current_version_id 决定),供 CLI 显示
    current_version: str | None = None
    if skill.current_version_id:
        ver_row = (
            await db.execute(
                select(SkillVersion.version).where(SkillVersion.id == skill.current_version_id)
            )
        ).first()
        if ver_row:
            current_version = ver_row[0]

    # Priority 1: Read from files_json (uploaded or synced skills)
    if skill.files_json:
        try:
            files = _json.loads(skill.files_json)
            content = files.get("SKILL.md", "")
            if content:
                content_hash = skill.content_hash or SkillService.compute_hash(content)
                return SkillContentResponse(
                    name=name,
                    content=content,
                    content_hash=content_hash,
                    files_json=files,
                    version=current_version,
                )
        except _json.JSONDecodeError:
            pass

    # Priority 2: Read from GitHub (by github_path or skill name)
    paths_to_try = []
    if skill.github_path:
        paths_to_try.append(f"{skill.github_path}/SKILL.md")
        paths_to_try.append(f"skills/{skill.github_path}/SKILL.md")
    paths_to_try.append(f"skills/{name}/SKILL.md")
    paths_to_try.append(f"{name}/SKILL.md")

    for path in paths_to_try:
        content = await github_service.get_file_content(path)
        if content:
            content_hash = SkillService.compute_hash(content)
            # Backfill files_json for future requests
            skill.files_json = _json.dumps({"SKILL.md": content}, ensure_ascii=False)
            await db.commit()
            return SkillContentResponse(
                name=name, content=content, content_hash=content_hash, version=current_version
            )

    raise HTTPException(status_code=404, detail="SKILL.md not found")


# ── GET /api/skills/{name}/files/{path:path} ─────────────────────────
# 让 SKILL.md 里的相对链接(references/foo.md 等)能点开看到内容。
# 优先 files_json,fallback GitHub(第三方 skill);拒绝 .. 防穿越。

@router.get("/{name}/files/{path:path}")
async def get_skill_file(
    name: str,
    path: str,
    current_user: dict | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    # path 安全校验:禁止 .. / 绝对路径;统一成 forward-slash
    norm = path.replace("\\", "/").lstrip("/")
    if ".." in norm.split("/"):
        raise HTTPException(status_code=400, detail="Invalid path")

    service = SkillService(db)
    skill = await service.get_skill(name)
    if not skill:
        raise HTTPException(status_code=404, detail=f"Skill '{name}' not found")

    # 1. files_json
    if skill.files_json:
        try:
            files = _json.loads(skill.files_json)
            if norm in files:
                return {"name": name, "path": norm, "content": files[norm]}
        except _json.JSONDecodeError:
            pass

    # 2. GitHub fallback(第三方/同步过的 skill)
    paths_to_try: list[str] = []
    if skill.github_skill_path:
        paths_to_try.append(f"{skill.github_skill_path.rstrip('/')}/{norm}")
    if skill.github_path:
        paths_to_try.append(f"{skill.github_path.rstrip('/')}/{norm}")
    paths_to_try.append(f"skills/{name}/{norm}")
    paths_to_try.append(f"{name}/{norm}")

    for p in paths_to_try:
        try:
            content = await github_service.get_file_content(p)
        except Exception:
            # GitHub PAT 没配 / 网络问题 / 等等 — 当成"没找到"继续 fallback
            content = None
        if content:
            return {"name": name, "path": norm, "content": content}

    raise HTTPException(status_code=404, detail=f"File not found: {norm}")


# ── GET /api/skills/{name}/exists ────────────────────────────────────
# 发布表单上传 zip 后探测:这个 name 是不是已经在库里。前端据此决定要不要
# 把"本次版本说明"切成必填,以及让用户确认是新建还是更新。

@router.get("/{name}/exists")
async def check_skill_exists(
    name: str,
    db: AsyncSession = Depends(get_db),
):
    service = SkillService(db)
    skill = await service.get_skill(name)
    if not skill:
        return {"exists": False}

    # 当前最大版本号,前端 prefill / 校验时显示出来引导
    latest = (
        await db.execute(
            select(SkillVersion)
            .where(SkillVersion.skill_id == skill.id)
            .order_by(SkillVersion.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()

    return {
        "exists": True,
        "current_version": latest.version if latest else None,
        "is_owner_required": True,  # 后端会强制 author_id == current_user
    }


# ── GET /api/skills/{name}/version-history ───────────────────────────
# 详情页右侧「版本更新记录」卡片用,时间倒序。

@router.get("/{name}/version-history")
async def get_version_history(
    name: str,
    current_user: dict | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    service = SkillService(db)
    skill = await service.get_skill(name)
    if not skill:
        raise HTTPException(status_code=404, detail=f"Skill '{name}' not found")

    # 普通用户(非管理员、非作者)看不到 yanked 版本(P2#8)
    user_id = current_user.get("sub") if current_user else None
    role = current_user.get("role") if current_user else None
    can_see_yanked = role in ("admin", "super_admin") or user_id == skill.author_id

    base_query = select(SkillVersion).where(SkillVersion.resource_id == skill.id)
    if not can_see_yanked:
        base_query = base_query.where(SkillVersion.is_yanked.is_(False))

    rows = (await db.execute(base_query.order_by(SkillVersion.created_at.desc()))).scalars().all()

    # batch fill author_name
    author_ids = {r.author_id for r in rows if r.author_id}
    name_map: dict[int, str] = {}
    if author_ids:
        result = await db.execute(select(User.id, User.name).where(User.id.in_(author_ids)))
        name_map = {row.id: row.name for row in result.all()}

    owner, repo = settings.github_repo.split("/", 1) if "/" in settings.github_repo else (settings.github_repo, "")

    items = []
    for r in rows:
        commit_url = (
            f"https://github.com/{owner}/{repo}/commit/{r.git_commit_sha}"
            if r.git_commit_sha
            else None
        )
        items.append({
            "id": r.id,
            "version": r.version,
            "changelog": r.changelog,
            "git_commit_sha": r.git_commit_sha,
            "commit_url": commit_url,
            "author_id": r.author_id,
            "author_name": name_map.get(r.author_id) if r.author_id else None,
            "created_at": r.created_at.isoformat() if r.created_at else None,
            "is_current": r.id == skill.current_version_id,
            "is_yanked": r.is_yanked,
        })

    return {
        "items": items,
        "total": len(items),
        "current_version_id": skill.current_version_id,
    }

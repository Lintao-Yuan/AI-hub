"""/api/plugin/* routes — public list/search/info + manifest.json + CLI install reporting + admin CRUD."""

import json
import re

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.middleware.auth import get_current_user, get_optional_user, require_admin
from app.models.resource import PluginSpec, Resource, ResourceInstall
from app.models.user import User
from app.schemas.plugin import (
    BundledComponent,
    GithubUrlBody,
    PluginCreateRequest,
    PluginInstallRequest,
    PluginListResponse,
    PluginManifestResponse,
    PluginPreviewResponse,
    PluginResponse,
    PluginScanResponse,
    PluginUpdateRequest,
    PreviewGithubBody,
    ScannedPlugin,
    SubmitGithubBody,
)
from app.services.event_service import EventService
from app.services.plugin_service import (
    PluginService,
    fetch_from_github,
    get_github_head_sha,
    scan_github_for_plugins,
)
from app.services.visibility_service import (
    resolve_browse_dept_ids,
    resolve_user_dept_ids,
    set_resource_dept_scope,
)

router = APIRouter(prefix="/api/plugin", tags=["plugin"])


# 7 unified resource categories. Map any English upstream value or legacy
# 5-category Chinese label defensively to one of these.
from app.utils.categories import normalize_category as _normalize_category

admin_router = APIRouter(prefix="/api/admin/plugin", tags=["admin"])


_GITHUB_URL_RE = re.compile(
    r"^https://github\.com/"
    r"([a-zA-Z0-9_.-]+)/"
    r"([a-zA-Z0-9_.-]+?)"
    r"(?:\.git)?"
    r"(?:/(?:tree|blob)/[^/]+/(.+))?"
    r"/?$"
)


def _parse_github_url(url: str) -> tuple[str, str, str | None]:
    m = _GITHUB_URL_RE.match(url.strip())
    if not m:
        raise HTTPException(
            status_code=422,
            detail="GitHub URL 格式错误,支持:\n"
                   "  https://github.com/owner/repo\n"
                   "  https://github.com/owner/repo/tree/main/plugins/code-review",
        )
    return m.group(1), m.group(2), m.group(3)


async def _fill_author_names(db: AsyncSession, items: list[PluginResponse]) -> None:
    author_ids = {r.author_id for r in items if r.author_id}
    if not author_ids:
        return
    result = await db.execute(select(User.id, User.name).where(User.id.in_(author_ids)))
    name_map = {row.id: row.name for row in result.all()}
    for r in items:
        r.author_name = name_map.get(r.author_id)


# ── public read ─────────────────────────────────────────────────────


@router.get("", response_model=PluginListResponse)
async def list_plugins(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    q: str | None = Query(None),
    category: str | None = Query(None),
    source: str | None = Query(None),
    status: str = Query("published"),
    view: str = Query("mine", pattern="^(mine|all)$"),
    dept_id: int | None = Query(None),
    current_user: dict | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    if status != "published":
        is_admin = current_user and current_user.get("role") in ("admin", "super_admin")
        if not is_admin:
            status = "published"
    if dept_id is not None:
        user_dept_ids = await resolve_browse_dept_ids(db, dept_id)
    else:
        user_dept_ids = await resolve_user_dept_ids(db, current_user)
    service = PluginService(db)
    items, total = await service.list_plugins(
        page=page, page_size=page_size, q=q, category=category, source=source, status=status,
        user_dept_ids=user_dept_ids, view=view,
    )
    await _fill_author_names(db, items)
    return PluginListResponse(items=items, total=total, page=page, page_size=page_size)


@router.get("/search", response_model=PluginListResponse)
async def search_plugins(
    q: str = Query(..., min_length=1),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    view: str = Query("mine", pattern="^(mine|all)$"),
    dept_id: int | None = Query(None),
    current_user: dict | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    if dept_id is not None:
        user_dept_ids = await resolve_browse_dept_ids(db, dept_id)
    else:
        user_dept_ids = await resolve_user_dept_ids(db, current_user)
    service = PluginService(db)
    items, total = await service.search_plugins(
        q=q, page=page, page_size=page_size,
        user_dept_ids=user_dept_ids, view=view,
    )
    await _fill_author_names(db, items)
    return PluginListResponse(items=items, total=total, page=page, page_size=page_size)


@router.get("/manifest.json")
async def get_manifest(db: AsyncSession = Depends(get_db)):
    """Public marketplace.json — Claude Code can `/plugin marketplace add <this URL>`."""
    service = PluginService(db)
    plugins = await service.get_manifest()
    resp = PluginManifestResponse(plugins=plugins)
    # use by_alias so $schema renders properly (pydantic field is schema_url)
    return resp.model_dump(by_alias=True, exclude_none=True)


@router.get("/{name}", response_model=PluginResponse)
async def get_plugin(
    name: str,
    db: AsyncSession = Depends(get_db),
):
    service = PluginService(db)
    item = await service.get_plugin(name)
    if item is None:
        raise HTTPException(status_code=404, detail=f"Plugin '{name}' not found")
    await _fill_author_names(db, [item])
    return item


# ── install / uninstall ─────────────────────────────────────────────


@router.get("/{name}/me-installed")
async def my_install_status(
    name: str,
    client: str = Query(...),
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Whether the calling user has an install record for this plugin/client.

    Used by the frontend Deploy panel to poll install/uninstall completion —
    install_count is a global counter that does not increment on re-install,
    but the per-user install record is a reliable boolean signal.
    """
    service = PluginService(db)
    rid = await service.get_resource_id(name)
    if rid is None:
        raise HTTPException(status_code=404, detail=f"Plugin '{name}' not found")
    row = (
        await db.execute(
            select(ResourceInstall).where(
                ResourceInstall.user_id == current_user["sub"],
                ResourceInstall.resource_id == rid,
                ResourceInstall.client == client,
            )
        )
    ).scalar_one_or_none()
    return {"installed": row is not None}


@router.post("/{name}/install", status_code=204)
async def install_plugin(
    name: str,
    body: PluginInstallRequest,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    service = PluginService(db)
    inserted = await service.record_install(
        user_id=current_user["sub"],
        plugin_name=name,
        client=body.client,
        source=body.source,
        version=body.version,
    )
    if not inserted:
        return
    rid = await service.get_resource_id(name)
    if rid is not None:
        events = EventService(db)
        await events.log_event(
            user_id=current_user["sub"],
            event_type="plugin_install",
            skill_id=rid,
            metadata={"plugin_name": name, "client": body.client, "source": body.source},
        )


@router.delete("/{name}/install", status_code=204)
async def uninstall_plugin(
    name: str,
    client: str = Query(...),
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    service = PluginService(db)
    removed = await service.record_uninstall(
        user_id=current_user["sub"], plugin_name=name, client=client
    )
    if removed:
        rid = await service.get_resource_id(name)
        events = EventService(db)
        await events.log_event(
            user_id=current_user["sub"],
            event_type="plugin_uninstall",
            skill_id=rid,
            metadata={"plugin_name": name, "client": client},
        )


# ── GitHub ingest (third-party curation) ────────────────────────────


@router.post("/scan-github", response_model=PluginScanResponse)
async def scan_github(
    body: GithubUrlBody,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Walk a GitHub repo's git tree for `.claude-plugin/plugin.json` files."""
    owner, repo, url_path = _parse_github_url(body.github_url)
    full_repo = f"{owner}/{repo}"
    try:
        head_sha = await get_github_head_sha(full_repo)
    except ValueError as e:
        raise HTTPException(status_code=502, detail=str(e))
    if not head_sha:
        raise HTTPException(status_code=404, detail=f"仓库 '{full_repo}' 不存在或私有")
    found = await scan_github_for_plugins(full_repo)
    if url_path:
        normalized = url_path.rstrip("/")
        found = [p for p in found if p["dir_path"] == normalized or p["dir_path"].startswith(normalized + "/")]
    if not found:
        raise HTTPException(
            status_code=404,
            detail=f"在 {full_repo} 没找到 .claude-plugin/plugin.json",
        )
    return PluginScanResponse(
        repo_owner=owner,
        repo_name=repo,
        head_sha=head_sha,
        plugins=[ScannedPlugin(**p) for p in found],
    )


@router.post("/preview-github", response_model=PluginPreviewResponse)
async def preview_github(
    body: PreviewGithubBody,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Fetch plugin.json + scan bundled components without writing to DB."""
    owner, repo, url_path = _parse_github_url(body.github_url)
    full_repo = f"{owner}/{repo}"
    try:
        head_sha = await get_github_head_sha(full_repo)
    except ValueError as e:
        raise HTTPException(status_code=502, detail=str(e))
    if not head_sha:
        raise HTTPException(status_code=404, detail=f"仓库 '{full_repo}' 不存在或私有")

    # priority: explicit body.plugin_path > url_path > root
    plugin_path = body.plugin_path or url_path or None
    if plugin_path:
        plugin_path = plugin_path.rstrip("/")

    plugin_json_obj, components, marketplace_meta = await fetch_from_github(full_repo, plugin_path, head_sha)
    if plugin_json_obj is None:
        raise HTTPException(
            status_code=404,
            detail=f"找不到 {full_repo}/{plugin_path or '<root>'}/.claude-plugin/plugin.json",
        )

    pj_name = plugin_json_obj.get("name") or repo
    return PluginPreviewResponse(
        name=pj_name,
        display_name=plugin_json_obj.get("displayName") or pj_name,
        description=plugin_json_obj.get("description"),
        author=plugin_json_obj.get("author") if isinstance(plugin_json_obj.get("author"), dict) else None,
        version=plugin_json_obj.get("version"),
        homepage=plugin_json_obj.get("homepage"),
        plugin_json=plugin_json_obj,
        bundled_components=components,
        git_sha=head_sha,
        source_repo=full_repo,
        source_path=plugin_path,
        upstream_marketplace_name=(marketplace_meta or {}).get("name"),
        upstream_marketplace_source=(marketplace_meta or {}).get("source"),
    )


@router.post("/submit-github", response_model=PluginResponse, status_code=201)
async def submit_github(
    body: SubmitGithubBody,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Curate a third-party plugin from GitHub. Default status = pending_review."""
    owner, repo, url_path = _parse_github_url(body.github_url)
    full_repo = f"{owner}/{repo}"
    try:
        head_sha = await get_github_head_sha(full_repo)
    except ValueError as e:
        raise HTTPException(status_code=502, detail=str(e))
    if not head_sha:
        raise HTTPException(status_code=404, detail=f"仓库 '{full_repo}' 不存在或私有")

    plugin_path = body.plugin_path or url_path or None
    if plugin_path:
        plugin_path = plugin_path.rstrip("/")

    plugin_json_obj, components, marketplace_meta = await fetch_from_github(full_repo, plugin_path, head_sha)
    if plugin_json_obj is None:
        raise HTTPException(status_code=404, detail="找不到 plugin.json")
    if not marketplace_meta:
        raise HTTPException(
            status_code=422,
            detail=(
                f"仓库 '{full_repo}' 根目录没有 .claude-plugin/marketplace.json，"
                "无法收录。HCT Hub 只支持来自合法 marketplace 的 plugin（这样安装时才能"
                "使用上游 marketplace，而不是借道 hct-plugins）。"
            ),
        )

    candidate_name = (body.name_override or plugin_json_obj.get("name") or repo).strip()
    pj_name = (plugin_json_obj.get("name") or repo).strip()
    published = set(marketplace_meta.get("published_plugins") or [])
    if published and pj_name not in published:
        raise HTTPException(
            status_code=422,
            detail=(
                f"plugin '{pj_name}' 在 {full_repo}/.claude-plugin/marketplace.json 的 plugins[] 列表里"
                f"找不到——这通常是仓库里的示例/模板目录，不是真正发布的 plugin。"
                f"已发布的 plugin: {', '.join(sorted(published)[:10])}"
                f"{' ...' if len(published) > 10 else ''}"
            ),
        )

    name = candidate_name
    # uniqueness check (per type)
    existing = await db.execute(
        select(Resource).where(Resource.type == "plugin", Resource.name == name)
    )
    if existing.scalar_one_or_none():
        raise HTTPException(
            status_code=409,
            detail=f"Plugin '{name}' 已存在,请用 name_override 改名后重试",
        )

    display_name = (body.display_name or "").strip() or plugin_json_obj.get("displayName") or name
    description = (body.description or "").strip() or plugin_json_obj.get("description")
    homepage = plugin_json_obj.get("homepage") or f"https://github.com/{full_repo}"

    resource = Resource(
        type="plugin",
        name=name,
        display_name=display_name,
        description=description,
        author_id=current_user["sub"],
        status="pending_review",
        visibility="public",
        source="third_party",
    )
    db.add(resource)
    await db.flush()

    spec = PluginSpec(
        resource_id=resource.id,
        source_type="github",
        source_repo=full_repo,
        source_path=plugin_path,
        git_sha=head_sha,
        ref="main",
        plugin_version=plugin_json_obj.get("version"),
        plugin_json=json.dumps(plugin_json_obj),
        bundled_components_json=json.dumps([c.model_dump() for c in components]) if components else None,
        category=_normalize_category(body.category),
        homepage_url=homepage,
        upstream_marketplace_name=marketplace_meta["name"],
        upstream_marketplace_source=marketplace_meta["source"],
    )
    db.add(spec)
    await db.flush()
    # 自动识别可见部门:发布人祖先链(L3 + L2 + L1)
    dept_ids = await resolve_user_dept_ids(db, current_user)
    await set_resource_dept_scope(db, resource, dept_ids)
    await db.commit()
    await db.refresh(resource)
    await db.refresh(spec)

    service = PluginService(db)
    return await service.get_plugin(name)


# ── admin ───────────────────────────────────────────────────────────


@admin_router.post("", response_model=PluginResponse, status_code=201)
async def admin_create_plugin(
    body: PluginCreateRequest,
    current_user: dict = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    service = PluginService(db)
    if hasattr(body, "category") and body.category is not None:
        body.category = _normalize_category(body.category)
    try:
        return await service.admin_create(author_id=current_user["sub"], body=body)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@admin_router.patch("/{plugin_id}", response_model=PluginResponse)
async def admin_update_plugin(
    plugin_id: int,
    body: PluginUpdateRequest,
    current_user: dict = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    service = PluginService(db)
    if hasattr(body, "category") and body.category is not None:
        body.category = _normalize_category(body.category)
    try:
        return await service.admin_update(plugin_id=plugin_id, body=body)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


@admin_router.delete("/{plugin_id}", status_code=204)
async def admin_delete_plugin(
    plugin_id: int,
    current_user: dict = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    service = PluginService(db)
    try:
        await service.admin_delete(plugin_id=plugin_id)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


@admin_router.post("/{plugin_id}/sync", response_model=PluginResponse)
async def admin_sync_plugin(
    plugin_id: int,
    current_user: dict = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Force re-fetch plugin.json + bundled components from GitHub."""
    service = PluginService(db)
    try:
        return await service.admin_sync(plugin_id=plugin_id)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

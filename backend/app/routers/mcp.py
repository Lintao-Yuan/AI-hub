"""/api/mcp/* routes — public list/search/info + CLI install reporting + admin CRUD."""

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.middleware.auth import get_current_user, get_optional_user, require_admin
from app.models.resource import ResourceInstall
from app.models.user import User
from app.schemas.mcp import (
    McpCreateRequest,
    McpInstallRequest,
    McpListResponse,
    McpManifestResponse,
    McpResponse,
    McpUpdateRequest,
    McpUninstallRequest,
)
from app.services.event_service import EventService
from app.services.mcp_service import McpService
from app.services.visibility_service import resolve_browse_dept_ids, resolve_user_dept_ids
from app.utils.categories import normalize_category as _normalize_category

router = APIRouter(prefix="/api/mcp", tags=["mcp"])
admin_router = APIRouter(prefix="/api/admin/mcp", tags=["admin"])


async def _fill_author_names(db: AsyncSession, items: list[McpResponse]) -> None:
    author_ids = {r.author_id for r in items if r.author_id}
    if not author_ids:
        return
    result = await db.execute(select(User.id, User.name).where(User.id.in_(author_ids)))
    name_map = {row.id: row.name for row in result.all()}
    for r in items:
        r.author_name = name_map.get(r.author_id)


# ── public read ─────────────────────────────────────────────────────


@router.get("", response_model=McpListResponse)
async def list_mcps(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    q: str | None = Query(None),
    server_type: str | None = Query(None),
    category: str | None = Query(None),
    source: str | None = Query(None),
    status: str = Query("published", description="published | draft | pending_review | rejected | all"),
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
    service = McpService(db)
    items, total = await service.list_mcps(
        page=page, page_size=page_size, q=q, server_type=server_type,
        category=category, source=source, status=status,
        user_dept_ids=user_dept_ids, view=view,
    )
    await _fill_author_names(db, items)
    return McpListResponse(items=items, total=total, page=page, page_size=page_size)


@router.get("/search", response_model=McpListResponse)
async def search_mcps(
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
    service = McpService(db)
    items, total = await service.search_mcps(
        q=q, page=page, page_size=page_size,
        user_dept_ids=user_dept_ids, view=view,
    )
    await _fill_author_names(db, items)
    return McpListResponse(items=items, total=total, page=page, page_size=page_size)


@router.get("/manifest", response_model=McpManifestResponse)
async def get_manifest(
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    service = McpService(db)
    return McpManifestResponse(mcps=await service.get_manifest())


@router.get("/{name}", response_model=McpResponse)
async def get_mcp(
    name: str,
    current_user: dict | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    service = McpService(db)
    item = await service.get_mcp(name)
    if item is None:
        raise HTTPException(status_code=404, detail=f"MCP '{name}' not found")
    await _fill_author_names(db, [item])
    return item


@router.get("/{name}/me-installed")
async def my_mcp_install_status(
    name: str,
    client: str = Query(...),
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Whether the calling user has an install record for this MCP/client.

    Used by the frontend Deploy panel to poll install/uninstall completion.
    """
    service = McpService(db)
    rid = await service.get_resource_id(name)
    if rid is None:
        raise HTTPException(status_code=404, detail=f"MCP '{name}' not found")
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


# ── install / uninstall (CLI + web) ─────────────────────────────────


@router.post("/{name}/install", status_code=204)
async def install_mcp(
    name: str,
    body: McpInstallRequest,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    service = McpService(db)
    inserted = await service.record_install(
        user_id=current_user["sub"],
        mcp_name=name,
        client=body.client,
        source=body.source,
        version=body.version,
    )
    if not inserted:
        # already installed for this (user, mcp, client) tuple — keep idempotent
        return
    rid = await service.get_resource_id(name)
    if rid is not None:
        events = EventService(db)
        await events.log_event(
            user_id=current_user["sub"],
            event_type="mcp_install",
            skill_id=rid,
            metadata={"mcp_name": name, "client": body.client, "source": body.source},
        )


@router.delete("/{name}/install", status_code=204)
async def uninstall_mcp(
    name: str,
    client: str = Query(..., description="claude-code | cursor | windsurf | vscode"),
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    service = McpService(db)
    removed = await service.record_uninstall(
        user_id=current_user["sub"], mcp_name=name, client=client
    )
    if removed:
        rid = await service.get_resource_id(name)
        events = EventService(db)
        await events.log_event(
            user_id=current_user["sub"],
            event_type="mcp_uninstall",
            skill_id=rid,
            metadata={"mcp_name": name, "client": client},
        )


# ── admin ───────────────────────────────────────────────────────────


@admin_router.post("", response_model=McpResponse, status_code=201)
async def admin_create_mcp(
    body: McpCreateRequest,
    current_user: dict = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    service = McpService(db)
    if hasattr(body, "category") and body.category is not None:
        body.category = _normalize_category(body.category)
    # 自动识别可见部门:发布人祖先链(L3 + L2 + L1)
    body.visible_dept_ids = await resolve_user_dept_ids(db, current_user)
    try:
        return await service.admin_create(author_id=current_user["sub"], body=body)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@admin_router.patch("/{mcp_id}", response_model=McpResponse)
async def admin_update_mcp(
    mcp_id: int,
    body: McpUpdateRequest,
    current_user: dict = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    service = McpService(db)
    if hasattr(body, "category") and body.category is not None:
        body.category = _normalize_category(body.category)
    try:
        return await service.admin_update(mcp_id=mcp_id, body=body)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


@admin_router.delete("/{mcp_id}", status_code=204)
async def admin_delete_mcp(
    mcp_id: int,
    current_user: dict = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    service = McpService(db)
    try:
        await service.admin_delete(mcp_id=mcp_id)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))

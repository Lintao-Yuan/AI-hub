"""/api/apps/* — internal app navigation routes (public read + admin CRUD)."""

import os
import secrets
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.middleware.auth import get_optional_user, require_admin
from app.schemas.internal_app import (
    AppCreateRequest,
    AppListResponse,
    AppResponse,
    AppUpdateRequest,
)
from app.services.internal_app_service import InternalAppService
from app.services.visibility_service import resolve_browse_dept_ids, resolve_user_dept_ids


router = APIRouter(prefix="/api/apps", tags=["apps"])
admin_router = APIRouter(prefix="/api/admin/apps", tags=["admin"])


# 图标上传保存目录(被 main.py 挂载到 /static/uploads)
UPLOAD_ROOT = Path(__file__).resolve().parents[2] / "data" / "uploads" / "app-icons"
UPLOAD_ROOT.mkdir(parents=True, exist_ok=True)
_ALLOWED_IMG_EXT = {".png", ".jpg", ".jpeg", ".webp", ".svg", ".gif"}
_MAX_ICON_SIZE = 2 * 1024 * 1024  # 2 MB


def _is_admin(user: dict | None) -> bool:
    return bool(user and user.get("role") in ("admin", "super_admin"))


@router.get("", response_model=AppListResponse)
async def list_apps(
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    q: str | None = Query(None),
    category: str | None = Query(None),
    view: str = Query("mine", pattern="^(mine|all)$"),
    dept_id: int | None = Query(None),
    source: str | None = Query(None),
    current_user: dict | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    if dept_id is not None:
        user_dept_ids = await resolve_browse_dept_ids(db, dept_id)
    else:
        user_dept_ids = await resolve_user_dept_ids(db, current_user)
    service = InternalAppService(db)
    items, total = await service.list_apps(
        page=page, page_size=page_size, q=q, category=category,
        is_admin=_is_admin(current_user),
        user_dept_ids=user_dept_ids, view=view, source=source,
    )
    return AppListResponse(items=items, total=total, page=page, page_size=page_size)


@router.get("/{name}", response_model=AppResponse)
async def get_app(
    name: str,
    current_user: dict | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
):
    user_dept_ids = await resolve_user_dept_ids(db, current_user)
    service = InternalAppService(db)
    item = await service.get_by_name(
        name, is_admin=_is_admin(current_user),
        user_dept_ids=user_dept_ids, view="mine",
    )
    if item is None:
        raise HTTPException(status_code=404, detail=f"App '{name}' not found")
    return item


# ── admin ───────────────────────────────────────────────────────────


@admin_router.get("", response_model=AppListResponse)
async def admin_list_apps(
    page: int = Query(1, ge=1),
    page_size: int = Query(100, ge=1, le=200),
    q: str | None = Query(None),
    current_user: dict = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    service = InternalAppService(db)
    items, total = await service.list_apps(
        page=page, page_size=page_size, q=q, is_admin=True, view="all"
    )
    return AppListResponse(items=items, total=total, page=page, page_size=page_size)


@admin_router.post("", response_model=AppResponse, status_code=201)
async def admin_create_app(
    body: AppCreateRequest,
    current_user: dict = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    service = InternalAppService(db)
    # 自动识别可见部门:发布人祖先链(L3 + L2 + L1)
    body.visible_dept_ids = await resolve_user_dept_ids(db, current_user)
    try:
        return await service.admin_create(author_id=current_user["sub"], body=body)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@admin_router.patch("/{app_id}", response_model=AppResponse)
async def admin_update_app(
    app_id: int,
    body: AppUpdateRequest,
    current_user: dict = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    service = InternalAppService(db)
    try:
        return await service.admin_update(
            app_id=app_id, body=body, editor_id=current_user["sub"]
        )
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


@admin_router.delete("/{app_id}", status_code=204)
async def admin_delete_app(
    app_id: int,
    current_user: dict = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    service = InternalAppService(db)
    try:
        await service.admin_delete(app_id=app_id)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


@admin_router.post("/upload-icon")
async def admin_upload_icon(
    file: UploadFile = File(...),
    current_user: dict = Depends(require_admin),
):
    """图标上传 — 返回 {url} 给前端写入 icon_url 字段。"""
    name = file.filename or ""
    ext = os.path.splitext(name)[1].lower()
    if ext not in _ALLOWED_IMG_EXT:
        raise HTTPException(
            status_code=422,
            detail=f"仅支持 {sorted(_ALLOWED_IMG_EXT)} 格式",
        )
    raw = await file.read()
    if len(raw) > _MAX_ICON_SIZE:
        raise HTTPException(status_code=413, detail="图标超过 2 MB 限制")

    safe_name = f"{secrets.token_urlsafe(12)}{ext}"
    path = UPLOAD_ROOT / safe_name
    with path.open("wb") as f:
        f.write(raw)
    # /static 由 main.py StaticFiles 提供
    return {"url": f"/static/uploads/app-icons/{safe_name}"}

import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from fastapi.responses import RedirectResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.middleware.auth import get_current_user
from app.models.resource import ResourceInstall
from app.models.user import User
from app.schemas.auth import (
    AuthPollResponse,
    HctctlReadyReportRequest,
    RefreshRequest,
    RefreshResponse,
    TokenResponse,
)
from app.schemas.user import UserResponse
from app.services.auth_service import AuthService
from app.utils.feishu import feishu_client

router = APIRouter(prefix="/api/auth", tags=["auth"])
auth_service = AuthService()

# In-memory session store (will move to Redis later)
# value: None (pending) | {"access_token": str, "refresh_token": str} (ready)
_auth_sessions: dict[str, dict[str, str] | None] = {}


async def _user_has_any_install_records(db: AsyncSession, user_id: int) -> bool:
    row = (
        await db.execute(
            select(ResourceInstall.id)
            .where(ResourceInstall.user_id == user_id)
            .limit(1)
        )
    ).scalar_one_or_none()
    return row is not None


def _should_show_hctctl_tutorial(user: User, has_any_install_records: bool) -> bool:
    hctctl_ready = user.hctctl_ready_at is not None
    return not (hctctl_ready or has_any_install_records)


@router.get("/feishu")
async def feishu_oauth_redirect(session_id: str = Query(default="")):
    if not session_id:
        session_id = str(uuid.uuid4())
    _auth_sessions[session_id] = None
    redirect_uri = settings.feishu_redirect_uri
    url = (
        f"https://open.feishu.cn/open-apis/authen/v1/authorize"
        f"?app_id={settings.feishu_app_id}"
        f"&redirect_uri={redirect_uri}"
        f"&state={session_id}"
    )
    return RedirectResponse(url=url)


@router.get("/feishu/callback")
async def feishu_oauth_callback(
    code: str = Query(...),
    state: str = Query(default=""),
    db: AsyncSession = Depends(get_db),
):
    try:
        oauth_result = await feishu_client.get_user_by_code(code)
    except RuntimeError as e:
        raise HTTPException(status_code=400, detail=str(e))

    user = await auth_service.get_or_create_user(
        db,
        # 兼容旧调用约定:期望 {"data": {...}}
        {"data": oauth_result["user_info"]},
        user_access_token=oauth_result.get("access_token"),
        user_refresh_token=oauth_result.get("refresh_token"),
        token_expires_in=oauth_result.get("expires_in"),
    )
    token = auth_service.create_jwt(
        user_id=user.id,
        name=user.name,
        role=user.role,
        department_id=user.department_id,
        level1_dept_id=user.level1_dept_id,
        level2_dept_id=user.level2_dept_id,
    )
    refresh_token = auth_service.create_refresh_token(user_id=user.id)

    if state and state in _auth_sessions:
        _auth_sessions[state] = {"access_token": token, "refresh_token": refresh_token}

    # Redirect to frontend callback page with both tokens
    frontend_url = (
        f"{settings.frontend_url}/auth/callback"
        f"?access_token={token}&refresh_token={refresh_token}"
    )
    return RedirectResponse(url=frontend_url)


@router.get("/poll/{session_id}", response_model=AuthPollResponse)
async def poll_auth(session_id: str):
    if session_id not in _auth_sessions:
        raise HTTPException(status_code=404, detail="Session not found")
    tokens = _auth_sessions.get(session_id)
    if tokens:
        del _auth_sessions[session_id]
        return AuthPollResponse(
            status="ready",
            access_token=tokens["access_token"],
            refresh_token=tokens["refresh_token"],
        )
    return AuthPollResponse(status="pending")


@router.post("/refresh", response_model=RefreshResponse)
async def refresh_access_token(
    body: RefreshRequest,
    db: AsyncSession = Depends(get_db),
):
    """用 refresh_token 换一个新的 access_token。
    refresh_token 本身不轮换(简化客户端);90 天后用户重新登录即可。"""
    user_id = auth_service.verify_refresh_token(body.refresh_token)
    if not user_id:
        raise HTTPException(status_code=401, detail="Invalid or expired refresh token")
    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if not user or user.status != "active":
        raise HTTPException(status_code=401, detail="User not found or inactive")
    access_token = auth_service.create_jwt(
        user_id=user.id,
        name=user.name,
        role=user.role,
        department_id=user.department_id,
        level1_dept_id=user.level1_dept_id,
        level2_dept_id=user.level2_dept_id,
    )
    return RefreshResponse(access_token=access_token)


@router.post("/hctctl-ready", status_code=status.HTTP_204_NO_CONTENT)
async def report_hctctl_ready(
    body: HctctlReadyReportRequest,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(User).where(User.id == current_user["sub"]))
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    now = datetime.now(timezone.utc)
    if user.hctctl_ready_at is None:
        user.hctctl_ready_at = now
    user.hctctl_last_reported_at = now
    user.hctctl_last_report_version = body.hctctl_version
    user.hctctl_ready_source = body.source
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/me", response_model=UserResponse)
async def get_me(
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(User).where(User.id == current_user["sub"]))
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    # 顺手把三个部门 id 解析成名字,前端不用再额外查一次
    from app.models.department import Department
    dept_ids = [d for d in (user.department_id, user.level1_dept_id, user.level2_dept_id) if d]
    name_map: dict[int, str] = {}
    if dept_ids:
        rows = (
            await db.execute(
                select(Department.id, Department.name).where(Department.id.in_(dept_ids))
            )
        ).all()
        name_map = {r[0]: r[1] for r in rows}

    has_any_install_records = await _user_has_any_install_records(db, user.id)

    resp = UserResponse.model_validate(user)
    resp.department_name = name_map.get(user.department_id) if user.department_id else None
    resp.level1_dept_name = name_map.get(user.level1_dept_id) if user.level1_dept_id else None
    resp.level2_dept_name = name_map.get(user.level2_dept_id) if user.level2_dept_id else None
    resp.should_show_hctctl_tutorial = _should_show_hctctl_tutorial(user, has_any_install_records)
    return resp

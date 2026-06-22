import json
import logging
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select, or_
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.middleware.auth import get_current_user, require_admin
from app.models.department import Department, FeishuSyncLog
from app.models.event import UsageEvent
from app.models.install import SkillInstall
from app.models.resource import Resource
from app.models.skill import Skill, SkillVersion
from app.models.user import User
from app.schemas.skill import (
    RoleUpdateRequest,
    RollbackRequest,
    SkillStatusUpdateRequest,
    SkillUpdateRequest,
    YankRequest,
)
from app.services.feishu_sync_service import FeishuSyncService
from app.services.github_service import github_service
from app.services.plugin_service import PluginService
from app.services.mcp_service import McpService
from app.services.event_service import EventService
from app.services.skill_service import SkillService
from app.services.storage_service import create_version_with_snapshot
from app.services.lark_notify_service import notify_skill_version_change
from app.services.visibility_service import (
    get_resource_dept_ids,
    set_resource_dept_scope,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/admin", tags=["admin"])


@router.get("/install-trend")
async def install_trend(
    days: int = Query(7, ge=1, le=90),
    current_user: dict = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Daily install/deploy counts for the last N days, broken down by resource type.

    Returns: { dates: ["MM/DD", ...], skills: [n, ...], mcps: [n, ...], plugins: [n, ...] }
    """
    now = datetime.now(timezone.utc)
    since = (now - timedelta(days=days - 1)).replace(hour=0, minute=0, second=0, microsecond=0)

    # Pull all install events in window with resource type
    rows = (
        await db.execute(
            select(UsageEvent.event_type, UsageEvent.resource_id, UsageEvent.created_at, Resource.type)
            .outerjoin(Resource, Resource.id == UsageEvent.resource_id)
            .where(
                UsageEvent.created_at >= since,
                UsageEvent.event_type.in_(["install", "mcp_install", "plugin_install"]),
            )
        )
    ).all()

    # Build day buckets
    dates: list[str] = []
    skills_buckets: dict[str, int] = {}
    mcps_buckets: dict[str, int] = {}
    plugins_buckets: dict[str, int] = {}
    for i in range(days):
        d = since + timedelta(days=i)
        key = d.strftime("%m/%d")
        dates.append(key)
        skills_buckets[key] = 0
        mcps_buckets[key] = 0
        plugins_buckets[key] = 0

    for ev_type, _rid, created_at, resource_type in rows:
        if not created_at:
            continue
        # SQLite returns naive datetimes — coerce
        ts = created_at if created_at.tzinfo else created_at.replace(tzinfo=timezone.utc)
        key = ts.strftime("%m/%d")
        if key not in skills_buckets:
            continue
        if ev_type == "plugin_install" or resource_type == "plugin":
            plugins_buckets[key] += 1
        elif ev_type == "mcp_install" or resource_type == "mcp":
            mcps_buckets[key] += 1
        else:
            skills_buckets[key] += 1

    return {
        "dates": dates,
        "skills": [skills_buckets[d] for d in dates],
        "mcps": [mcps_buckets[d] for d in dates],
        "plugins": [plugins_buckets[d] for d in dates],
    }


@router.get("/events")
async def list_events(
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    event_type: str | None = Query(None, description="精确 event_type;一般用 action+resource_type 代替"),
    action: str | None = Query(None, description="install | uninstall | rollback | yank | unyank | update"),
    user_id: int | None = Query(None),
    skill_id: int | None = Query(None),
    resource_type: str | None = Query(None, description="skill | mcp | plugin"),
    search: str | None = Query(None, description="跨字段模糊匹配:用户名/资源名/metadata/操作词/类型词"),
    start_date: str | None = Query(None, description="开始时间 ISO 字符串(含)"),
    end_date: str | None = Query(None, description="结束时间 ISO 字符串(不含)"),
    current_user: dict = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    # action 动作 → event_type 集合(跨 Skill / MCP / Plugin)
    ACTION_TO_TYPES = {
        "install": {"install", "mcp_install", "plugin_install"},
        "uninstall": {"uninstall", "mcp_uninstall", "plugin_uninstall"},
        "rollback": {"version_rollback"},
        "yank": {"version_yank"},
        "unyank": {"version_unyank"},
        "update": {"update"},
    }
    # 资源类型 → event_type 集合(同时覆盖 resource_id=NULL 的旧 MCP/Plugin 事件)
    RESOURCE_TYPE_TO_TYPES = {
        "skill": {
            "install", "uninstall",
            "version_rollback", "version_yank", "version_unyank", "update",
        },
        "mcp": {"mcp_install", "mcp_uninstall"},
        "plugin": {"plugin_install", "plugin_uninstall"},
    }

    query = select(UsageEvent).order_by(UsageEvent.created_at.desc())

    # 组合 action × resource_type
    event_types_filter: set[str] | None = None
    if action:
        event_types_filter = set(ACTION_TO_TYPES.get(action, set()))
    if resource_type:
        rt_set = RESOURCE_TYPE_TO_TYPES.get(resource_type, set())
        event_types_filter = event_types_filter & rt_set if event_types_filter is not None else set(rt_set)
    if event_types_filter is not None:
        # 显式空集 → 强制返回 0 行(例如 action=rollback + resource_type=mcp 没有这种事件)
        if not event_types_filter:
            query = query.where(UsageEvent.event_type == "__none__")
        else:
            query = query.where(UsageEvent.event_type.in_(event_types_filter))

    # 精确 event_type 旧参数(向后兼容,与 action 并列)
    if event_type:
        query = query.where(UsageEvent.event_type == event_type)
    if user_id:
        query = query.where(UsageEvent.user_id == user_id)
    if skill_id:
        query = query.where(UsageEvent.skill_id == skill_id)

    # 时间窗口过滤
    from datetime import datetime
    def _parse_iso(s: str):
        try:
            return datetime.fromisoformat(s.replace("Z", "+00:00"))
        except Exception:
            return None
    if start_date:
        dt = _parse_iso(start_date)
        if dt is not None:
            query = query.where(UsageEvent.created_at >= dt)
    if end_date:
        dt = _parse_iso(end_date)
        if dt is not None:
            query = query.where(UsageEvent.created_at < dt)
    if search:
        # 跨字段搜索:用户名 / 资源名 / 资源展示名 / metadata 文本;
        # 并把 "安装/卸载/撤回" 这类中文操作词、"Skill/MCP/Plugin" 这类资源类型词
        # 映射到对应的 event_type / Resource.type 上,让搜索能同时命中"操作"和"类型"列
        like = f"%{search}%"
        from sqlalchemy import String as SQLString, cast

        op_event_types: list[str] = []
        if "安装" in search:
            op_event_types += ["install", "mcp_install", "plugin_install"]
        if "卸载" in search:
            op_event_types += ["uninstall", "mcp_uninstall", "plugin_uninstall"]
        if "撤回" in search:
            op_event_types.append("version_yank")
        if "恢复" in search:
            op_event_types.append("version_unyank")
        if "回退" in search:
            op_event_types.append("version_rollback")
        if "更新" in search:
            op_event_types.append("update")

        type_terms: list[str] = []
        s_lower = search.strip().lower()
        if s_lower in ("skill", "技能"):
            type_terms.append("skill")
        if s_lower == "mcp":
            type_terms.append("mcp")
        if s_lower in ("plugin", "插件"):
            type_terms.append("plugin")

        conditions = [
            User.name.ilike(like),
            Resource.name.ilike(like),
            Resource.display_name.ilike(like),
            cast(UsageEvent.metadata_, SQLString).ilike(like),
        ]
        if op_event_types:
            conditions.append(UsageEvent.event_type.in_(op_event_types))
        if type_terms:
            conditions.append(Resource.type.in_(type_terms))

        query = (
            query.outerjoin(User, User.id == UsageEvent.user_id)
            .outerjoin(Resource, Resource.id == UsageEvent.resource_id)
            .where(or_(*conditions))
        )

    count_query = select(func.count()).select_from(query.subquery())
    total = (await db.execute(count_query)).scalar() or 0

    query = query.offset((page - 1) * page_size).limit(page_size)
    result = await db.execute(query)
    events = result.scalars().all()

    # Batch fetch user and resource info for display.
    # Events may reference any resource type (skill / mcp / plugin) via resource_id.
    user_ids = {e.user_id for e in events if e.user_id}
    resource_ids = {e.skill_id for e in events if e.skill_id}

    user_map: dict[int, dict] = {}
    if user_ids:
        users_result = await db.execute(select(User).where(User.id.in_(user_ids)))
        for u in users_result.scalars().all():
            user_map[u.id] = {"name": u.name, "avatar_url": u.avatar_url, "email": u.email}

    resource_map: dict[int, dict] = {}
    if resource_ids:
        resources_result = await db.execute(
            select(Resource).where(Resource.id.in_(resource_ids))
        )
        for r in resources_result.scalars().all():
            resource_map[r.id] = {
                "name": r.name,
                "display_name": r.display_name,
                "type": r.type,
            }

    def _iso_utc(dt):
        if dt is None:
            return None
        # Ensure tz-aware so the frontend can convert to BJ time correctly.
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.isoformat()

    return {
        "items": [
            {
                "id": e.id,
                "user_id": e.user_id,
                "user_name": user_map.get(e.user_id, {}).get("name"),
                "user_avatar": user_map.get(e.user_id, {}).get("avatar_url"),
                "event_type": e.event_type,
                "skill_id": e.skill_id,
                "skill_name": resource_map.get(e.skill_id, {}).get("name"),
                "skill_display_name": resource_map.get(e.skill_id, {}).get("display_name"),
                "resource_type": resource_map.get(e.skill_id, {}).get("type"),
                "metadata": e.metadata_,
                "created_at": _iso_utc(e.created_at),
            }
            for e in events
        ],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


@router.get("/users")
async def list_users(
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    role: str | None = Query(None),
    status: str | None = Query(None),
    department_id: int | None = Query(None),
    search: str | None = Query(None),
    current_user: dict = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    query = select(User)
    if role:
        query = query.where(User.role == role)
    if status:
        query = query.where(User.status == status)
    if department_id:
        query = query.where(User.department_id == department_id)
    if search:
        query = query.where(
            or_(
                User.name.ilike(f"%{search}%"),
                User.email.ilike(f"%{search}%"),
                User.en_name.ilike(f"%{search}%"),
            )
        )

    count_query = select(func.count()).select_from(query.subquery())
    total = (await db.execute(count_query)).scalar() or 0

    query = query.order_by(User.id).offset((page - 1) * page_size).limit(page_size)
    result = await db.execute(query)
    users = result.scalars().all()

    # Batch fetch installed resources (skill / mcp / plugin) for each user
    user_ids = [u.id for u in users]
    skill_map: dict[int, list[dict]] = {uid: [] for uid in user_ids}
    mcp_map: dict[int, list[dict]] = {uid: [] for uid in user_ids}
    plugin_map: dict[int, list[dict]] = {uid: [] for uid in user_ids}

    if user_ids:
        from app.models.resource import ResourceInstall
        installs_result = await db.execute(
            select(ResourceInstall, Resource)
            .join(Resource, Resource.id == ResourceInstall.resource_id)
            .where(ResourceInstall.user_id.in_(user_ids))
        )
        for install, resource in installs_result.all():
            entry = {
                "resource_id": resource.id,
                "name": resource.name,
                "display_name": resource.display_name,
                "version": install.version,
                "source": install.source,
                "client": install.client,
                "installed_at": install.installed_at.isoformat() if install.installed_at else None,
            }
            if resource.type == "mcp":
                mcp_map[install.user_id].append(entry)
            elif resource.type == "plugin":
                plugin_map[install.user_id].append(entry)
            else:
                # skill — keep legacy field names for FE backwards compat
                skill_map[install.user_id].append({
                    "skill_id": resource.id,
                    "skill_name": resource.name,
                    "display_name": resource.display_name,
                    "version": install.version,
                    "source": install.source,
                    "installed_at": install.installed_at.isoformat() if install.installed_at else None,
                })

    return {
        "items": [
            {
                "id": u.id,
                "name": u.name,
                "en_name": u.en_name,
                "email": u.email,
                "avatar_url": u.avatar_url,
                "job_title": u.job_title,
                "department_id": u.department_id,
                "role": u.role,
                "status": u.status,
                "last_login_at": u.last_login_at.isoformat() if u.last_login_at else None,
                "created_at": u.created_at.isoformat() if u.created_at else None,
                "installed_skills": skill_map.get(u.id, []),
                "installed_mcps": mcp_map.get(u.id, []),
                "installed_plugins": plugin_map.get(u.id, []),
            }
            for u in users
        ],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


@router.patch("/users/{user_id}/role")
async def update_user_role(
    user_id: int,
    body: RoleUpdateRequest,
    current_user: dict = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    if body.role not in ("user", "admin"):
        raise HTTPException(status_code=400, detail="角色必须是 user 或 admin")

    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="用户不存在")

    user.role = body.role
    await db.commit()
    return {"id": user.id, "name": user.name, "role": user.role}


@router.get("/skills")
async def list_admin_skills(
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    status: str | None = Query(None),
    current_user: dict = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    service = SkillService(db)
    skills, total = await service.list_all_skills(page=page, page_size=page_size, status=status)

    # Batch fetch installed users for each skill
    skill_ids = [s.id for s in skills]
    install_map: dict[int, list[dict]] = {sid: [] for sid in skill_ids}

    if skill_ids:
        installs_result = await db.execute(
            select(SkillInstall, User)
            .join(User, User.id == SkillInstall.user_id)
            .where(SkillInstall.skill_id.in_(skill_ids))
        )
        for install, user in installs_result.all():
            install_map[install.skill_id].append({
                "user_id": user.id,
                "name": user.name,
                "avatar_url": user.avatar_url,
                "department_id": user.department_id,
                "version": install.version,
                "source": install.source,
                "installed_at": install.installed_at.isoformat() if install.installed_at else None,
            })

    items = []
    for s in skills:
        tags = await service.get_skill_tags(s.id)
        items.append({
            "id": s.id,
            "name": s.name,
            "display_name": s.display_name,
            "description": s.description,
            "author_id": s.author_id,
            "github_path": s.github_path,
            "status": s.status,
            "install_count": s.install_count,
            "star_count": s.star_count,
            "visibility": s.visibility,
            "featured": s.featured,
            "review_comment": s.review_comment,
            "github_pr_url": s.github_pr_url,
            "files_json": s.files_json,
            "source": s.source,
            "github_owner": s.github_owner,
            "github_repo_name": s.github_repo_name,
            "last_synced_at": s.last_synced_at.isoformat() if s.last_synced_at else None,
            "created_at": s.created_at.isoformat() if s.created_at else None,
            "updated_at": s.updated_at.isoformat() if s.updated_at else None,
            "tags": tags,
            "installed_users": install_map.get(s.id, []),
        })

    return {"items": items, "total": total, "page": page, "page_size": page_size}


@router.patch("/skills/{skill_id}/status")
async def update_skill_status(
    skill_id: int,
    body: SkillStatusUpdateRequest,
    current_user: dict = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    # reject 时必须传 reason
    if body.status == "rejected" and not body.reason:
        raise HTTPException(status_code=400, detail="拒绝时必须填写原因")

    service = SkillService(db)
    try:
        skill = await service.update_skill_status(skill_id, body.status, body.reason)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    # When publishing, push files to GitHub main branch — ONLY for internal skills
    # AND only when the global push flag is enabled
    if (
        body.status == "published"
        and skill.files_json
        and skill.source != "third_party"
        and settings.skills_github_push_enabled
    ):
        try:
            files_dict: dict[str, str] = json.loads(skill.files_json)
            # Determine version from latest SkillVersion record
            ver_result = await db.execute(
                select(SkillVersion)
                .where(SkillVersion.skill_id == skill.id)
                .order_by(SkillVersion.created_at.desc())
                .limit(1)
            )
            latest_ver = ver_result.scalar_one_or_none()
            version = latest_ver.version if latest_ver else "1.0.0"

            # Determine author name
            author_result = await db.execute(select(User).where(User.id == skill.author_id))
            author = author_result.scalar_one_or_none()
            author_name = author.name if author else "Unknown"

            pr_url, commit_sha = await github_service.push_skill_to_branch(
                skill_name=skill.name,
                version=version,
                files_dict=files_dict,
                author_name=author_name,
                changelog=latest_ver.changelog if latest_ver else None,
            )
            skill.github_pr_url = pr_url
            # Record the SHA on the latest version row so the version-history
            # card on the detail page can link to the commit.
            if latest_ver and commit_sha:
                latest_ver.git_commit_sha = commit_sha
            await db.commit()
            await db.refresh(skill)
        except Exception as e:
            logger.error("Failed to push skill %s to GitHub: %s", skill.name, e)

    # When unpublishing (draft), delete from GitHub — ONLY for internal skills
    if body.status == "draft" and skill.name and skill.source != "third_party":
        try:
            await github_service.delete_skill_from_branch(skill.name, github_path=skill.github_path)
            skill.github_pr_url = None
            await db.commit()
            await db.refresh(skill)
        except Exception as e:
            logger.error("Failed to delete skill %s from GitHub: %s", skill.name, e)

    return {"id": skill.id, "name": skill.name, "status": skill.status, "review_comment": skill.review_comment, "github_pr_url": skill.github_pr_url}


@router.patch("/skills/{skill_id}")
async def update_skill_meta(
    skill_id: int,
    body: SkillUpdateRequest,
    current_user: dict = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Admin partial update — display_name / description / description_zh / category / featured / icon_url / visible_dept_ids。"""
    skill = (await db.execute(select(Skill).where(Skill.id == skill_id))).scalar_one_or_none()
    if not skill:
        raise HTTPException(status_code=404, detail=f"Skill {skill_id} not found")

    data = body.model_dump(exclude_unset=True)
    # visible_dept_ids 走关联表,不能直接 setattr
    dept_ids_change = data.pop("visible_dept_ids", None)
    # author_id 需要校验用户存在
    new_author_id = data.pop("author_id", None)
    if new_author_id is not None:
        author = (await db.execute(select(User).where(User.id == new_author_id))).scalar_one_or_none()
        if author is None:
            raise HTTPException(status_code=400, detail=f"User {new_author_id} not found")
        skill.author_id = new_author_id

    for field, value in data.items():
        setattr(skill, field, value)

    if dept_ids_change is not None:
        await set_resource_dept_scope(db, skill, dept_ids_change)

    await db.commit()
    await db.refresh(skill)
    return {"ok": True, "id": skill_id}


@router.get("/skills/{skill_id}")
async def get_admin_skill(
    skill_id: int,
    current_user: dict = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Admin: fetch single skill by id (incl. drafts / rejected)."""
    skill = (await db.execute(select(Skill).where(Skill.id == skill_id))).scalar_one_or_none()
    if not skill:
        raise HTTPException(status_code=404, detail=f"Skill {skill_id} not found")

    service = SkillService(db)
    tags = await service.get_skill_tags(skill.id)
    from app.schemas.skill import SkillResponse  # local import to avoid cycle
    resp = SkillResponse.model_validate(skill)
    resp.tags = tags
    resp.visible_dept_ids = await get_resource_dept_ids(db, skill.id)
    # 填充作者姓名(供 admin 编辑页的作者选择器显示当前作者)
    if skill.author_id:
        author = (await db.execute(select(User).where(User.id == skill.author_id))).scalar_one_or_none()
        resp.author_name = author.name if author else None
    return resp


@router.delete("/skills/{skill_id}", status_code=204)
async def delete_skill(
    skill_id: int,
    current_user: dict = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Hard-delete a skill (admin only)."""
    service = SkillService(db)
    try:
        await service.delete_skill(skill_id)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))


@router.get("/departments")
async def list_departments(
    current_user: dict = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(Department).order_by(Department.level, Department.name))
    depts = result.scalars().all()
    return {
        "items": [
            {
                "id": d.id,
                "name": d.name,
                "feishu_dept_id": d.feishu_dept_id,
                "parent_id": d.parent_id,
                "level": d.level,
                "status": d.status,
            }
            for d in depts
        ]
    }


@router.get("/sync/logs")
async def list_sync_logs(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    current_user: dict = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    count_query = select(func.count()).select_from(FeishuSyncLog)
    total = (await db.execute(count_query)).scalar() or 0

    query = (
        select(FeishuSyncLog)
        .order_by(FeishuSyncLog.created_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    result = await db.execute(query)
    logs = result.scalars().all()

    return {
        "items": [
            {
                "id": log.id,
                "sync_type": log.sync_type,
                "status": log.status,
                "total_count": log.total_count,
                "created_count": log.created_count,
                "updated_count": log.updated_count,
                "error_message": log.error_message,
                "started_at": log.started_at.isoformat() if log.started_at else None,
                "finished_at": log.finished_at.isoformat() if log.finished_at else None,
                "created_at": log.created_at.isoformat() if log.created_at else None,
            }
            for log in logs
        ],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


@router.post("/sync/feishu")
async def trigger_feishu_sync(
    current_user: dict = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    await _prune_old_sync_logs(db)
    service = FeishuSyncService(db)
    dept_log = await service.sync_departments()
    user_log = await service.sync_users()
    return {
        "departments": {"status": dept_log.status, "total": dept_log.total_count, "created": dept_log.created_count, "updated": dept_log.updated_count},
        "users": {"status": user_log.status, "total": user_log.total_count, "created": user_log.created_count, "updated": user_log.updated_count},
    }


@router.post("/sync/github")
async def trigger_github_sync(
    current_user: dict = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Sync skills from the hct-skills GitHub repo into the database."""
    await _prune_old_sync_logs(db)
    repo_skills = await github_service.sync_repo_skills()

    created = 0
    updated = 0
    unchanged = 0

    for item in repo_skills:
        name = item["name"]
        description = item.get("description", "")
        content_hash = item["content_hash"]
        version = item.get("version", "0.0.0")
        skill_md_content = item.get("skill_md_content", "")
        dir_path = item.get("dir_path", f"skills/{name}")

        result = await db.execute(select(Skill).where(Skill.name == name))
        existing = result.scalar_one_or_none()

        if existing:
            if existing.content_hash == content_hash:
                unchanged += 1
                continue

            existing.description = description
            existing.content_hash = content_hash
            existing.files_json = json.dumps({"SKILL.md": skill_md_content}, ensure_ascii=False)
            existing.github_path = f"{dir_path}/SKILL.md"
            await db.flush()

            await create_version_with_snapshot(
                db,
                resource=existing,
                version=version,
                content_hash=content_hash,
                files={"SKILL.md": skill_md_content},
                author_id=current_user["sub"],
                changelog="GitHub sync",
            )
            updated += 1
        else:
            skill = Skill(
                name=name,
                display_name=name,
                description=description,
                author_id=current_user["sub"],  # 执行同步的管理员
                content_hash=content_hash,
                files_json=json.dumps({"SKILL.md": skill_md_content}, ensure_ascii=False),
                status="published",
                visibility="public",
                github_path=f"{dir_path}/SKILL.md",
            )
            db.add(skill)
            await db.flush()

            await create_version_with_snapshot(
                db,
                resource=skill,
                version=version,
                content_hash=content_hash,
                files={"SKILL.md": skill_md_content},
                author_id=current_user["sub"],
                changelog="Initial GitHub sync",
            )
            created += 1

    await db.commit()

    return {
        "synced": len(repo_skills),
        "created": created,
        "updated": updated,
        "unchanged": unchanged,
    }


# ── batch sync: plugins / mcp-doctor + 90-day log retention ──────────────

LOG_RETENTION_DAYS = 90


async def _prune_old_sync_logs(db: AsyncSession) -> int:
    """Best-effort cleanup of sync logs older than LOG_RETENTION_DAYS.
    Returns number of rows deleted."""
    cutoff = datetime.now(timezone.utc) - timedelta(days=LOG_RETENTION_DAYS)
    rows = (
        await db.execute(select(FeishuSyncLog).where(FeishuSyncLog.created_at < cutoff))
    ).scalars().all()
    for r in rows:
        await db.delete(r)
    if rows:
        await db.commit()
    return len(rows)


async def _new_sync_log(db: AsyncSession, sync_type: str) -> FeishuSyncLog:
    log = FeishuSyncLog(
        sync_type=sync_type,
        status="running",
        started_at=datetime.now(timezone.utc),
    )
    db.add(log)
    await db.flush()
    return log


@router.post("/sync/plugin")
async def trigger_plugin_sync(
    current_user: dict = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Bulk re-fetch every github-sourced plugin: bump SHA to HEAD, refetch
    plugin.json + components, and demote failed ones to pending_review."""
    await _prune_old_sync_logs(db)
    log = await _new_sync_log(db, "plugin")
    try:
        result = await PluginService(db).admin_sync_all()
        log.status = "success" if result["failed"] == 0 else "partial"
        log.total_count = result["total"]
        log.created_count = 0
        log.updated_count = result["updated"]
        if result["failures"]:
            log.error_message = json.dumps(result["failures"], ensure_ascii=False)[:2000]
    except Exception as e:  # noqa: BLE001
        log.status = "failed"
        log.error_message = str(e)[:2000]
        log.finished_at = datetime.now(timezone.utc)
        await db.commit()
        raise HTTPException(status_code=500, detail=str(e))
    log.finished_at = datetime.now(timezone.utc)
    await db.commit()
    return result


@router.post("/sync/mcp-doctor")
async def trigger_mcp_doctor(
    current_user: dict = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """Run a static health check on every published MCP — verify command
    presence, env-var spec coverage, URL well-formedness. Doesn't actually
    spawn the server (too expensive); just flags obvious config holes."""
    await _prune_old_sync_logs(db)
    log = await _new_sync_log(db, "mcp_doctor")
    try:
        result = await McpService(db).run_doctor_all()
        log.status = "success" if result["failed"] == 0 else "partial"
        log.total_count = result["total"]
        log.created_count = result.get("healthy", 0)
        log.updated_count = result.get("warnings", 0)
        if result.get("issues"):
            log.error_message = json.dumps(result["issues"], ensure_ascii=False)[:2000]
    except Exception as e:  # noqa: BLE001
        log.status = "failed"
        log.error_message = str(e)[:2000]
        log.finished_at = datetime.now(timezone.utc)
        await db.commit()
        raise HTTPException(status_code=500, detail=str(e))
    log.finished_at = datetime.now(timezone.utc)
    await db.commit()
    return result


# ── Skill 版本控制:回退 / yank(管理员或原作者) ────────────────────────


async def _assert_admin_or_author(user: dict, skill: Skill) -> None:
    """权限:管理员或该 Skill 的原作者(决策 #3)。"""
    if user.get("role") in ("admin", "super_admin"):
        return
    if user.get("sub") == skill.author_id:
        return
    raise HTTPException(
        status_code=403, detail="需要管理员或该 Skill 作者权限"
    )


@router.post("/skills/{skill_id}/rollback")
async def rollback_skill_version(
    skill_id: int,
    body: RollbackRequest,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """全局回退某 Skill 到指定历史版本。

    操作:把 resources.current_version_id 指向 body.version_id,
    并同步 Resource.content_hash / files_json 到目标版本快照。
    目标版本不能处于 yank 状态。
    """
    skill = (
        await db.execute(select(Skill).where(Skill.id == skill_id))
    ).scalar_one_or_none()
    if skill is None:
        raise HTTPException(status_code=404, detail="Skill 不存在")
    await _assert_admin_or_author(current_user, skill)

    target = (
        await db.execute(
            select(SkillVersion).where(
                SkillVersion.id == body.version_id,
                SkillVersion.resource_id == skill_id,
            )
        )
    ).scalar_one_or_none()
    if target is None:
        raise HTTPException(
            status_code=404, detail="目标版本不存在或不属于该 Skill"
        )
    if target.is_yanked:
        raise HTTPException(
            status_code=400, detail="不能回退到已撤回(yank)的版本"
        )

    prev_version_id = skill.current_version_id
    skill.current_version_id = target.id
    skill.content_hash = target.content_hash
    if target.files_json is not None:
        skill.files_json = target.files_json

    await db.commit()

    # 审计日志 + 飞书通知作者(异步,best-effort)
    await EventService(db).log_event(
        user_id=current_user.get("sub", 0),
        event_type="version_rollback",
        skill_id=skill.id,
        metadata={
            "skill_name": skill.name,
            "from_version_id": prev_version_id,
            "to_version_id": target.id,
            "to_version": target.version,
            "reason": body.reason,
        },
    )
    await notify_skill_version_change(
        db,
        skill=skill,
        action="rollback",
        new_version=target.version,
        actor_id=current_user.get("sub"),
        reason=body.reason,
    )

    return {
        "skill_id": skill_id,
        "current_version_id": target.id,
        "version": target.version,
    }


@router.post("/skills/{skill_id}/yank")
async def yank_skill_version(
    skill_id: int,
    body: YankRequest,
    current_user: dict = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """撤回(yank)或取消撤回某历史版本。

    温和策略(决策 #4):已装该版本的用户不受影响,只阻止新用户安装。
    如果该版本恰好是 current_version_id,必须先回退到别的版本再 yank。
    """
    skill = (
        await db.execute(select(Skill).where(Skill.id == skill_id))
    ).scalar_one_or_none()
    if skill is None:
        raise HTTPException(status_code=404, detail="Skill 不存在")
    await _assert_admin_or_author(current_user, skill)

    target = (
        await db.execute(
            select(SkillVersion).where(
                SkillVersion.id == body.version_id,
                SkillVersion.resource_id == skill_id,
            )
        )
    ).scalar_one_or_none()
    if target is None:
        raise HTTPException(
            status_code=404, detail="目标版本不存在或不属于该 Skill"
        )

    if body.yanked and skill.current_version_id == target.id:
        raise HTTPException(
            status_code=400,
            detail="该版本是当前版本,请先回退到其他版本再 yank",
        )

    target.is_yanked = body.yanked
    await db.commit()

    # 审计 + 通知
    await EventService(db).log_event(
        user_id=current_user.get("sub", 0),
        event_type="version_yank" if body.yanked else "version_unyank",
        skill_id=skill.id,
        metadata={
            "skill_name": skill.name,
            "version_id": target.id,
            "version": target.version,
            "yanked": body.yanked,
            "reason": body.reason,
        },
    )
    await notify_skill_version_change(
        db,
        skill=skill,
        action="yank" if body.yanked else "unyank",
        new_version=target.version,
        actor_id=current_user.get("sub"),
        reason=body.reason,
    )

    return {
        "skill_id": skill_id,
        "version_id": target.id,
        "is_yanked": target.is_yanked,
    }


"""Visibility / department scope service.

中心化 resource 与 dept 关联的写入和查询过滤逻辑,避免在每个 service / router 重复。

数据模型:
- Resource.visibility: 'public' | 'restricted'
  - public: 全员可见 (resource_visible_depts 无对应行)
  - restricted: 仅 resource_visible_depts 中列出的部门可见
- 同样适用于 InternalApp 与 internal_app_visible_depts (后者通过 is_public 字段配合)

约定: 所有 db.execute 走 AsyncSession,调用方 await。
"""

from __future__ import annotations

from typing import Iterable

from sqlalchemy import delete, false as sa_false, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql import Select

from app.models.department import Department
from app.models.internal_app import InternalApp
from app.models.resource import (
    InternalAppVisibleDept,
    Resource,
    ResourceVisibleDept,
)
from app.models.user import User


def get_user_visible_dept_ids(user: User | dict | None) -> list[int]:
    """从 User ORM 或当前 user dict 提取祖先部门 ID 集合 (L3 自身 + L2 + L1)。

    严格匹配语义:resource.visible_dept_ids ∩ {L3, L2, L1} ≠ ∅ → 可见。
    若 dict 中没带这些字段(老 JWT),返回空列表 — 调用方应改用 resolve_user_dept_ids
    从 DB 中取。
    """
    if user is None:
        return []
    if isinstance(user, dict):
        d = user.get("department_id")
        l1 = user.get("level1_dept_id")
        l2 = user.get("level2_dept_id")
    else:
        d = getattr(user, "department_id", None)
        l1 = getattr(user, "level1_dept_id", None)
        l2 = getattr(user, "level2_dept_id", None)
    seen: set[int] = set()
    out: list[int] = []
    for v in (d, l2, l1):
        if v and int(v) not in seen:
            seen.add(int(v))
            out.append(int(v))
    return out


async def resolve_user_dept_ids(
    db: AsyncSession, user: dict | None
) -> list[int]:
    """从 user dict 解析祖先部门 ID 链 (L3 自身 → L2 → L1);老 JWT 兜底从 DB 取。

    若 User.level1_dept_id 也是 NULL (老用户没被飞书同步回填过),
    再降级到沿 Department.parent_id 从 user.department_id 一路向上找一级祖先。
    """
    if user is None:
        return []
    ids = get_user_visible_dept_ids(user)
    if ids:
        return ids
    user_id = user.get("sub") if isinstance(user, dict) else None
    if not user_id:
        return []
    row = (
        await db.execute(
            select(
                User.department_id,
                User.level1_dept_id,
                User.level2_dept_id,
            ).where(User.id == user_id)
        )
    ).first()
    if not row:
        return []
    dept_id, l1, l2 = row
    seen: set[int] = set()
    out: list[int] = []
    for v in (dept_id, l2, l1):
        if v and int(v) not in seen:
            seen.add(int(v))
            out.append(int(v))
    if out:
        return out

    # ── fallback: walk up departments.parent_id 找一级祖先 ──
    if not dept_id:
        return []
    cur_id: int | None = int(dept_id)
    chain: list[int] = []
    walked: set[int] = set()
    while cur_id and cur_id not in walked:
        walked.add(cur_id)
        chain.append(cur_id)
        nxt = (
            await db.execute(
                select(Department.parent_id).where(Department.id == cur_id)
            )
        ).scalar_one_or_none()
        cur_id = int(nxt) if nxt else None
    return chain


async def set_resource_dept_scope(
    db: AsyncSession, resource: Resource, dept_ids: Iterable[int] | None
) -> None:
    """设置 resource 的部门可见范围。空 / None = public;非空 = restricted。

    调用方负责 db.commit()。
    """
    await db.execute(
        delete(ResourceVisibleDept).where(
            ResourceVisibleDept.resource_id == resource.id
        )
    )
    ids = [int(d) for d in (dept_ids or []) if d is not None]
    if ids:
        for dept_id in ids:
            db.add(
                ResourceVisibleDept(resource_id=resource.id, dept_id=dept_id)
            )
        resource.visibility = "restricted"
    else:
        resource.visibility = "public"


async def set_app_dept_scope(
    db: AsyncSession, app: InternalApp, dept_ids: Iterable[int] | None
) -> None:
    """与 set_resource_dept_scope 同语义,但作用于 InternalApp。

    InternalApp 本身有 is_public 字段:空 = is_public=True;非空 = is_public=False。
    """
    await db.execute(
        delete(InternalAppVisibleDept).where(
            InternalAppVisibleDept.app_id == app.id
        )
    )
    ids = [int(d) for d in (dept_ids or []) if d is not None]
    if ids:
        for dept_id in ids:
            db.add(InternalAppVisibleDept(app_id=app.id, dept_id=dept_id))
        app.is_public = False
    else:
        app.is_public = True


async def get_resource_dept_ids(db: AsyncSession, resource_id: int) -> list[int]:
    rows = (
        await db.execute(
            select(ResourceVisibleDept.dept_id).where(
                ResourceVisibleDept.resource_id == resource_id
            )
        )
    ).all()
    return [r[0] for r in rows]


async def get_app_dept_ids(db: AsyncSession, app_id: int) -> list[int]:
    rows = (
        await db.execute(
            select(InternalAppVisibleDept.dept_id).where(
                InternalAppVisibleDept.app_id == app_id
            )
        )
    ).all()
    return [r[0] for r in rows]


async def get_resources_dept_ids_map(
    db: AsyncSession, resource_ids: list[int]
) -> dict[int, list[int]]:
    """批量取多个 resource 的可见部门列表 (用于列表接口避免 N+1)。"""
    if not resource_ids:
        return {}
    rows = (
        await db.execute(
            select(
                ResourceVisibleDept.resource_id, ResourceVisibleDept.dept_id
            ).where(ResourceVisibleDept.resource_id.in_(resource_ids))
        )
    ).all()
    result: dict[int, list[int]] = {rid: [] for rid in resource_ids}
    for rid, did in rows:
        result.setdefault(rid, []).append(did)
    return result


async def get_apps_dept_ids_map(
    db: AsyncSession, app_ids: list[int]
) -> dict[int, list[int]]:
    if not app_ids:
        return {}
    rows = (
        await db.execute(
            select(
                InternalAppVisibleDept.app_id, InternalAppVisibleDept.dept_id
            ).where(InternalAppVisibleDept.app_id.in_(app_ids))
        )
    ).all()
    result: dict[int, list[int]] = {aid: [] for aid in app_ids}
    for aid, did in rows:
        result.setdefault(aid, []).append(did)
    return result


def filter_resources_by_user_depts(
    stmt: Select,
    user_dept_ids: list[int],
    view: str = "mine",
    source: str | None = None,
) -> Select:
    """对 select(Resource) 类查询追加可见性过滤。v2 语义(见 docs/可见性模型重构方案 v2):

    模型:
      - 部门标签 = 资源面向哪些部门(targeting / 推荐),不是访问控制
      - 公司内部资源(source=internal):必有 visible_dept_ids。"全员可见"= 勾全 11 个部门
      - 第三方资源(source=third_party):无部门概念

    映射各 chip → 过滤:
      view='all' + source=None       → 不过滤 (「全部」chip)
      view='all' + source='internal' → 仅 source 过滤,**不按部门**(「公司内部」chip = 全 internal 总和)
      view='all' + source='third_party' → 仅第三方
      view='mine' (source 忽略)      → internal AND visible_depts ∩ user_dept_ids ≠ ∅
                                       (「仅我部门」chip = 面向我部门 / ▾ 切的部门的 internal)

    user_dept_ids 为空(未登录或无部门):"仅我部门"路径下看不到 internal。
    """
    # 「全部」chip:不过滤
    if view == "all" and not source:
        return stmt

    # 「第三方」chip:仅 source 过滤
    if source == "third_party":
        return stmt.where(Resource.source == "third_party")

    # 「公司内部」chip:仅 source 过滤,不按部门(=全 internal 资源总和)
    if view == "all" and source == "internal":
        return stmt.where(Resource.source == "internal")

    # 「仅我部门」(view='mine'):按部门 targeting 过滤
    if not user_dept_ids:
        return stmt.where(sa_false())

    visible_subq = (
        select(ResourceVisibleDept.resource_id)
        .where(ResourceVisibleDept.dept_id.in_(user_dept_ids))
        .scalar_subquery()
    )
    return stmt.where(
        (Resource.source == "internal") & (Resource.id.in_(visible_subq))
    )


def filter_apps_by_user_depts(
    stmt: Select,
    user_dept_ids: list[int],
    view: str = "mine",
    source: str | None = None,
) -> Select:
    """对 select(InternalApp) 追加可见性过滤,语义同 filter_resources_by_user_depts。

    应用没有第三方概念。
    """
    # 第三方:应用没有这个概念
    if source == "third_party":
        return stmt.where(sa_false())

    # 「全部」/「公司内部」:不按部门过滤(应用都是 internal)
    if view == "all":
        return stmt

    # 「仅我部门」:按部门 targeting 过滤
    if not user_dept_ids:
        return stmt.where(sa_false())

    visible_subq = (
        select(InternalAppVisibleDept.app_id)
        .where(InternalAppVisibleDept.dept_id.in_(user_dept_ids))
        .scalar_subquery()
    )
    return stmt.where(InternalApp.id.in_(visible_subq))


async def resolve_browse_dept_ids(db: AsyncSession, dept_id: int) -> list[int]:
    """ScopeBar ▾ 切其他部门浏览时展开的 id 集合:X 本身 + 所有后代部门(不含祖先)。

    语义:浏览部门 X = 看挂在 X 子树里的资源(精确标 X 或 X 任意后代的)。
      - 切 研发部(L1):看研发部 + 基建/感知/... 子部门下贴的资源
      - 切 基建(L2):看基建 + 4D Label/AI 效能/...
      - 切 AI 效能(L3):仅看精确贴 AI 效能 的资源(不会冒出"贴全员可见 = 贴 11 个 L1"的资源)

    跟"用户自己浏览自己"(resolve_user_dept_ids,走祖先链)语义不同:
      - 自己浏览 = 看全员可见的 + 跟我祖先链相关的(更宽)
      - 切别的部门浏览 = 只看那部门子树内的(更严格)
    """
    if not dept_id:
        return []
    rows = (await db.execute(select(Department.id, Department.parent_id))).all()
    children: dict[int, list[int]] = {}
    for did, pid in rows:
        if pid:
            children.setdefault(pid, []).append(did)

    out: set[int] = set()
    stack = [dept_id]
    while stack:
        cur = stack.pop()
        if cur in out:
            continue
        out.add(cur)
        stack.extend(children.get(cur, []))
    return list(out)


async def list_active_departments(db: AsyncSession) -> list[Department]:
    """树形选择器使用的部门字典 (level<=3,status=active)。"""
    rows = await db.scalars(
        select(Department)
        .where(Department.status == "active")
        .where(Department.level <= 3)
        .order_by(Department.level, Department.id)
    )
    return list(rows.all())

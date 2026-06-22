"""Usage report aggregation + Markdown rendering.

Generates a "platform usage report" Markdown document for a given period.
Active user定义 = 在周期内至少有一次 ResourceEvent(口径 B,即任意资源操作)。

Three sections only:
  一、用户变化      — active/new/cumulative + Top 10 active users + 每日活跃趋势图
  二、资源变化      — install/publish/total + 类型占比饼图 + Top 10 安装
  三、部门渗透分析  — 各 L1 部门:人数 / 活跃 / 活跃率
"""

from __future__ import annotations

import math
from datetime import date, datetime, time, timedelta, timezone
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.department import Department
from app.models.resource import Resource, ResourceEvent
from app.models.user import User

# install/uninstall/update event types across resource kinds
INSTALL_TYPES = {"install", "mcp_install", "plugin_install"}
UNINSTALL_TYPES = {"uninstall", "mcp_uninstall", "plugin_uninstall"}


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _to_utc_range(period_start: date, period_end: date) -> tuple[datetime, datetime]:
    """[start_of_day(period_start), start_of_next_day(period_end))  in UTC."""
    start = datetime.combine(period_start, time.min, tzinfo=timezone.utc)
    end = datetime.combine(period_end + timedelta(days=1), time.min, tzinfo=timezone.utc)
    return start, end


def _prev_period(period_start: date, period_end: date) -> tuple[date, date]:
    """Same-length window immediately preceding [period_start, period_end]."""
    length_days = (period_end - period_start).days + 1
    prev_end = period_start - timedelta(days=1)
    prev_start = prev_end - timedelta(days=length_days - 1)
    return prev_start, prev_end


def _delta_label(curr: int, prev: int) -> str:
    if prev == 0:
        return "—" if curr == 0 else "▲ 新增"
    pct = (curr - prev) / prev * 100
    if pct > 0:
        return f"▲ +{pct:.1f}%"
    if pct < 0:
        return f"▼ {pct:.1f}%"
    return "持平"


def _nice_max(value: int) -> int:
    """Round up to a tidy axis max with ~20% headroom (multiple of 5)."""
    if value <= 0:
        return 5
    target = math.ceil(value * 1.2)
    step = 5 if target <= 50 else 10 if target <= 200 else 50
    return int(math.ceil(target / step) * step)


async def _dept_path(db: AsyncSession, dept_id: int | None) -> str:
    """Compose L1/L2/L3 path string for a dept_id (deepest level the user has)."""
    if not dept_id:
        return "—"
    dept = await db.get(Department, dept_id)
    if not dept:
        return "—"
    parts: list[str] = [dept.name]
    cursor = dept
    while cursor.parent_id:
        parent = await db.get(Department, cursor.parent_id)
        if not parent:
            break
        parts.append(parent.name)
        cursor = parent
    return " / ".join(reversed(parts))


# ---------------------------------------------------------------------------
# Section computations
# ---------------------------------------------------------------------------

async def _active_user_count(db: AsyncSession, start: datetime, end: datetime) -> int:
    stmt = (
        select(func.count(func.distinct(ResourceEvent.user_id)))
        .where(ResourceEvent.created_at >= start, ResourceEvent.created_at < end)
    )
    return int((await db.execute(stmt)).scalar() or 0)


async def _new_user_count(db: AsyncSession, start: datetime, end: datetime) -> int:
    stmt = select(func.count(User.id)).where(User.created_at >= start, User.created_at < end)
    return int((await db.execute(stmt)).scalar() or 0)


async def _cumulative_user_count(db: AsyncSession, end: datetime) -> int:
    stmt = select(func.count(User.id)).where(User.created_at < end)
    return int((await db.execute(stmt)).scalar() or 0)


async def _install_count(db: AsyncSession, start: datetime, end: datetime) -> int:
    stmt = select(func.count(ResourceEvent.id)).where(
        ResourceEvent.event_type.in_(INSTALL_TYPES),
        ResourceEvent.created_at >= start,
        ResourceEvent.created_at < end,
    )
    return int((await db.execute(stmt)).scalar() or 0)


async def _uninstall_count(db: AsyncSession, start: datetime, end: datetime) -> int:
    stmt = select(func.count(ResourceEvent.id)).where(
        ResourceEvent.event_type.in_(UNINSTALL_TYPES),
        ResourceEvent.created_at >= start,
        ResourceEvent.created_at < end,
    )
    return int((await db.execute(stmt)).scalar() or 0)


async def _new_resource_count(db: AsyncSession, start: datetime, end: datetime) -> int:
    stmt = select(func.count(Resource.id)).where(
        Resource.created_at >= start,
        Resource.created_at < end,
        Resource.status == "published",
    )
    return int((await db.execute(stmt)).scalar() or 0)


async def _total_resource_count(db: AsyncSession, end: datetime) -> int:
    stmt = select(func.count(Resource.id)).where(
        Resource.created_at < end, Resource.status == "published"
    )
    return int((await db.execute(stmt)).scalar() or 0)


async def _daily_active(db: AsyncSession, start: datetime, end: datetime) -> list[int]:
    """Distinct active users per day (UTC day key), aligned to [start, end) window."""
    day = func.date(ResourceEvent.created_at)
    stmt = (
        select(day, func.count(func.distinct(ResourceEvent.user_id)))
        .where(ResourceEvent.created_at >= start, ResourceEvent.created_at < end)
        .group_by(day)
    )
    rows = (await db.execute(stmt)).all()
    by_day: dict[str, int] = {str(r[0]): int(r[1]) for r in rows}

    series: list[int] = []
    cursor = start
    while cursor < end:
        key = cursor.date().isoformat()
        series.append(by_day.get(key, 0))
        cursor += timedelta(days=1)
    return series


async def _top_active_users(
    db: AsyncSession, start: datetime, end: datetime, limit: int = 10
) -> list[dict[str, Any]]:
    stmt = (
        select(
            ResourceEvent.user_id,
            User.name,
            User.department_id,
            func.count(ResourceEvent.id).label("ops"),
        )
        .join(User, User.id == ResourceEvent.user_id)
        .where(ResourceEvent.created_at >= start, ResourceEvent.created_at < end)
        .group_by(ResourceEvent.user_id, User.name, User.department_id)
        .order_by(func.count(ResourceEvent.id).desc())
        .limit(limit)
    )
    rows = (await db.execute(stmt)).all()
    out: list[dict[str, Any]] = []
    for r in rows:
        out.append(
            {
                "name": r.name or "未知用户",
                "dept_path": await _dept_path(db, r.department_id),
                "ops": int(r.ops),
            }
        )
    return out


async def _type_breakdown(
    db: AsyncSession, start: datetime, end: datetime
) -> list[dict[str, Any]]:
    """Installs and uninstalls per resource kind (skill/mcp/plugin)."""
    mapping = {
        "Skill": ({"install"}, {"uninstall"}),
        "MCP": ({"mcp_install"}, {"mcp_uninstall"}),
        "Plugin": ({"plugin_install"}, {"plugin_uninstall"}),
    }
    out: list[dict[str, Any]] = []
    for label, (ins, uns) in mapping.items():
        ins_n = int(
            (
                await db.execute(
                    select(func.count(ResourceEvent.id)).where(
                        ResourceEvent.event_type.in_(ins),
                        ResourceEvent.created_at >= start,
                        ResourceEvent.created_at < end,
                    )
                )
            ).scalar()
            or 0
        )
        uns_n = int(
            (
                await db.execute(
                    select(func.count(ResourceEvent.id)).where(
                        ResourceEvent.event_type.in_(uns),
                        ResourceEvent.created_at >= start,
                        ResourceEvent.created_at < end,
                    )
                )
            ).scalar()
            or 0
        )
        out.append({"type": label, "installs": ins_n, "uninstalls": uns_n, "net": ins_n - uns_n})
    return out


async def _top_installed_resources(
    db: AsyncSession, start: datetime, end: datetime, limit: int = 10
) -> list[dict[str, Any]]:
    stmt = (
        select(
            ResourceEvent.resource_id,
            Resource.display_name,
            Resource.name,
            Resource.type,
            func.count(ResourceEvent.id).label("installs"),
        )
        .join(Resource, Resource.id == ResourceEvent.resource_id)
        .where(
            ResourceEvent.event_type.in_(INSTALL_TYPES),
            ResourceEvent.created_at >= start,
            ResourceEvent.created_at < end,
            ResourceEvent.resource_id.is_not(None),
        )
        .group_by(ResourceEvent.resource_id, Resource.display_name, Resource.name, Resource.type)
        .order_by(func.count(ResourceEvent.id).desc())
        .limit(limit)
    )
    rows = (await db.execute(stmt)).all()
    label_map = {"skill": "Skill", "mcp": "MCP", "plugin": "Plugin"}
    return [
        {
            "name": r.display_name or r.name,
            "type": label_map.get(r.type, r.type),
            "installs": int(r.installs),
        }
        for r in rows
    ]


async def _dept_penetration(
    db: AsyncSession, start: datetime, end: datetime
) -> tuple[list[dict[str, Any]], dict[str, int]]:
    """L1→L2→L3 nested dept stats. Returns (rows, totals).

    Each L1 row contains `children` (L2 rows), each of which contains its own
    `children` (L3 rows). Departments with 0 head and 0 active are pruned.
    """
    l_depts = (
        await db.execute(
            select(
                Department.id,
                Department.name,
                Department.parent_id,
                Department.level,
            )
            .where(Department.status == "active", Department.level.in_([1, 2, 3]))
            .order_by(Department.parent_id, Department.id)
        )
    ).all()

    # Headcount + active per-level via three group-bys
    async def grouped_count(col, condition=None):
        stmt = (
            select(col, func.count(User.id))
            .where(User.status == "active")
            .group_by(col)
        )
        if condition is not None:
            stmt = stmt.where(condition)
        rows = (await db.execute(stmt)).all()
        return {int(r[0]): int(r[1]) for r in rows if r[0] is not None}

    async def grouped_active(col):
        rows = (
            await db.execute(
                select(col, func.count(func.distinct(ResourceEvent.user_id)))
                .join(User, User.id == ResourceEvent.user_id)
                .where(ResourceEvent.created_at >= start, ResourceEvent.created_at < end)
                .group_by(col)
            )
        ).all()
        return {int(r[0]): int(r[1]) for r in rows if r[0] is not None}

    head_l1 = await grouped_count(User.level1_dept_id)
    head_l2 = await grouped_count(User.level2_dept_id)
    head_l3 = await grouped_count(User.department_id)  # department_id = deepest = L3 in practice
    act_l1 = await grouped_active(User.level1_dept_id)
    act_l2 = await grouped_active(User.level2_dept_id)
    act_l3 = await grouped_active(User.department_id)

    def make_row(dept_id: int, dept_name: str, head_map, act_map) -> dict[str, Any]:
        hc = head_map.get(dept_id, 0)
        ac = act_map.get(dept_id, 0)
        rate = (ac / hc * 100) if hc else 0
        return {"id": dept_id, "name": dept_name, "head": hc, "active": ac, "rate": rate, "children": []}

    # Index by id
    nodes: dict[int, dict[str, Any]] = {}
    parent_of: dict[int, int | None] = {}
    level_of: dict[int, int] = {}
    name_of: dict[int, str] = {}

    for did, dname, pid, lvl in l_depts:
        did_i = int(did)
        level_of[did_i] = int(lvl)
        name_of[did_i] = dname
        parent_of[did_i] = int(pid) if pid is not None else None
        if lvl == 1:
            nodes[did_i] = make_row(did_i, dname, head_l1, act_l1)
        elif lvl == 2:
            nodes[did_i] = make_row(did_i, dname, head_l2, act_l2)
        elif lvl == 3:
            nodes[did_i] = make_row(did_i, dname, head_l3, act_l3)

    # Link L3 under L2 under L1
    for did, node in nodes.items():
        pid = parent_of.get(did)
        if pid is None:
            continue
        if pid in nodes:
            nodes[pid]["children"].append(node)

    # Prune empty (head==0 and active==0) recursively, keep parents that have data anywhere in subtree
    def prune(node: dict[str, Any]) -> bool:
        kept_children = [c for c in node["children"] if prune(c)]
        node["children"] = sorted(kept_children, key=lambda x: (-x["active"], -x["head"]))
        return node["head"] > 0 or node["active"] > 0 or bool(node["children"])

    rows = []
    for did, node in nodes.items():
        if level_of[did] != 1:
            continue
        if prune(node):
            rows.append(node)

    rows.sort(key=lambda x: (-x["active"], -x["head"]))

    totals = {
        "head": sum(r["head"] for r in rows),
        "active": sum(r["active"] for r in rows),
    }
    return rows, totals


# ---------------------------------------------------------------------------
# Markdown rendering
# ---------------------------------------------------------------------------

def _render_summary_table(rows: list[tuple[str, int, int]]) -> str:
    lines = ["|  | 本期 | 上期 | 同比 |", "|---|---:|---:|:---:|"]
    for label, curr, prev in rows:
        lines.append(f"| {label} | {curr} | {prev} | {_delta_label(curr, prev)} |")
    return "\n".join(lines)


def _render_xychart_two_lines(
    title: str, axis_label: str, curr: list[int], prev: list[int]
) -> str:
    n = max(len(curr), len(prev))
    # x-axis labels: D1, D5, D10... — but mermaid needs a label per data point
    labels = [f"D{i + 1}" for i in range(n)]
    y_max = _nice_max(max([*curr, *prev, 1]))
    return (
        "```mermaid\n"
        "xychart-beta\n"
        f'  title "{title}"\n'
        f"  x-axis [{', '.join(labels)}]\n"
        f'  y-axis "{axis_label}" 0 --> {y_max}\n'
        f"  line {list(curr)}\n"
        f"  line {list(prev)}\n"
        "```"
    )


def _render_pie(title: str, slices: list[tuple[str, int]]) -> str:
    nonzero = [(k, v) for k, v in slices if v > 0]
    if not nonzero:
        return "_(本期暂无安装数据)_"
    lines = ["```mermaid", f'pie title {title}']
    for k, v in nonzero:
        lines.append(f'  "{k}" : {v}')
    lines.append("```")
    return "\n".join(lines)


def _render_top_active_users(rows: list[dict[str, Any]]) -> str:
    if not rows:
        return "_(本期暂无活跃用户)_"
    lines = ["| # | 用户 | 部门 | 操作数 |", "|:-:|------|------|------:|"]
    for i, r in enumerate(rows, 1):
        lines.append(f"| {i} | {r['name']} | {r['dept_path']} | {r['ops']} |")
    return "\n".join(lines)


def _render_type_breakdown(rows: list[dict[str, Any]]) -> str:
    total_ins = sum(r["installs"] for r in rows)
    total_uns = sum(r["uninstalls"] for r in rows)
    lines = [
        "| 资源类型 | 安装 | 占比 | 卸载 | 净增 |",
        "|----------|----:|----:|----:|----:|",
    ]
    for r in rows:
        pct = f"{r['installs'] / total_ins * 100:.1f}%" if total_ins else "—"
        lines.append(
            f"| {r['type']} | {r['installs']} | {pct} | {r['uninstalls']} | {r['net']:+d} |"
        )
    lines.append(
        f"| **合计** | **{total_ins}** | **100%** | **{total_uns}** | **{total_ins - total_uns:+d}** |"
    )
    return "\n".join(lines)


def _render_top_installed(rows: list[dict[str, Any]]) -> str:
    if not rows:
        return "_(本期暂无安装数据)_"
    lines = ["| # | 资源 | 类型 | 安装 |", "|:-:|------|:-:|----:|"]
    for i, r in enumerate(rows, 1):
        lines.append(f"| {i} | {r['name']} | {r['type']} | {r['installs']} |")
    return "\n".join(lines)


def _render_dept_section(
    rows: list[dict[str, Any]], totals: dict[str, int]
) -> str:
    """Per-L1 heading + nested L2/L3 sub-table. Empty cells filled with —."""
    if not rows:
        return "_(暂无部门数据)_"

    total_rate = (
        f"{totals['active'] / totals['head'] * 100:.0f}%" if totals["head"] else "—"
    )

    parts: list[str] = []
    parts.append(f"**整体活跃率** {totals['active']} / {totals['head']} = **{total_rate}**\n")
    parts.append("| 一级部门 | 人数 | 活跃 | 活跃率 |")
    parts.append("|----------|---:|---:|:---:|")
    for r in rows:
        rate = f"{r['rate']:.0f}%" if r["head"] else "—"
        parts.append(f"| {r['name']} | {r['head']} | {r['active']} | {rate} |")

    for r in rows:
        children = r.get("children", [])
        if not children:
            continue
        rate = f"{r['rate']:.0f}%" if r["head"] else "—"
        parts.append("")
        parts.append(f"### {r['name']}  ·  {r['head']} 人 / {r['active']} 活跃 / **{rate}**")
        parts.append("")
        parts.append("| 二级部门 | 三级部门 | 人数 | 活跃 | 活跃率 |")
        parts.append("|----------|----------|---:|---:|:---:|")
        for l2 in children:
            l2_rate = f"{l2['rate']:.0f}%" if l2["head"] else "—"
            grandchildren = l2.get("children", [])
            if not grandchildren:
                parts.append(
                    f"| {l2['name']} | — | {l2['head']} | {l2['active']} | {l2_rate} |"
                )
            else:
                parts.append(
                    f"| **{l2['name']}** | — | **{l2['head']}** | **{l2['active']}** | **{l2_rate}** |"
                )
                for l3 in grandchildren:
                    l3_rate = f"{l3['rate']:.0f}%" if l3["head"] else "—"
                    parts.append(
                        f"| — | {l3['name']} | {l3['head']} | {l3['active']} | {l3_rate} |"
                    )

    return "\n".join(parts)


# ---------------------------------------------------------------------------
# Public entry
# ---------------------------------------------------------------------------

async def generate_report(
    db: AsyncSession,
    period_start: date,
    period_end: date,
    operator_name: str,
    operator_email: str | None,
    scope_label: str = "全公司",
) -> dict[str, Any]:
    """Build the report. Returns dict with `markdown` (str) and `dept_tree` (list).

    The dept_tree is also serialised into markdown (flat indented table),
    but is returned separately so the preview UI can render it as a
    collapsible React tree component.
    """
    start_utc, end_utc = _to_utc_range(period_start, period_end)
    prev_start, prev_end = _prev_period(period_start, period_end)
    prev_start_utc, prev_end_utc = _to_utc_range(prev_start, prev_end)

    # ---- 一、用户 ----
    active_curr = await _active_user_count(db, start_utc, end_utc)
    active_prev = await _active_user_count(db, prev_start_utc, prev_end_utc)
    new_curr = await _new_user_count(db, start_utc, end_utc)
    new_prev = await _new_user_count(db, prev_start_utc, prev_end_utc)
    cum_curr = await _cumulative_user_count(db, end_utc)
    cum_prev = await _cumulative_user_count(db, prev_end_utc)

    daily_curr = await _daily_active(db, start_utc, end_utc)
    daily_prev = await _daily_active(db, prev_start_utc, prev_end_utc)

    top_users = await _top_active_users(db, start_utc, end_utc, limit=10)

    # ---- 二、资源 ----
    install_curr = await _install_count(db, start_utc, end_utc)
    install_prev = await _install_count(db, prev_start_utc, prev_end_utc)
    new_res_curr = await _new_resource_count(db, start_utc, end_utc)
    new_res_prev = await _new_resource_count(db, prev_start_utc, prev_end_utc)
    total_res_curr = await _total_resource_count(db, end_utc)
    total_res_prev = await _total_resource_count(db, prev_end_utc)

    type_rows = await _type_breakdown(db, start_utc, end_utc)
    top_resources = await _top_installed_resources(db, start_utc, end_utc, limit=10)

    # ---- 三、部门 ----
    dept_rows, dept_totals = await _dept_penetration(db, start_utc, end_utc)

    # ---- assemble ----
    gen_at = datetime.now(timezone.utc).astimezone(
        timezone(timedelta(hours=8))
    ).strftime("%Y-%m-%d %H:%M")
    operator = operator_name + (f" · {operator_email}" if operator_email else "")

    user_summary = _render_summary_table(
        [
            ("活跃用户", active_curr, active_prev),
            ("新增用户", new_curr, new_prev),
            ("累计用户", cum_curr, cum_prev),
        ]
    )

    resource_summary = _render_summary_table(
        [
            ("安装总次数", install_curr, install_prev),
            ("新发布资源", new_res_curr, new_res_prev),
            ("平台总资源", total_res_curr, total_res_prev),
        ]
    )

    daily_chart = _render_xychart_two_lines(
        "每日活跃用户(本期 vs 上期)", "活跃用户", daily_curr, daily_prev
    )

    pie_chart = _render_pie(
        "本期安装次数占比",
        [(r["type"], r["installs"]) for r in type_rows],
    )

    md = f"""# HCT Hub 使用情况报告

**周期** {period_start.isoformat()} ~ {period_end.isoformat()}(对比 {prev_start.isoformat()} ~ {prev_end.isoformat()})
**生成** {gen_at} · {operator} · {scope_label}

---

## 一、用户变化

{user_summary}

{daily_chart}

**活跃用户 Top 10**

{_render_top_active_users(top_users)}

---

## 二、资源变化

{resource_summary}

**各类型占比**

{pie_chart}

{_render_type_breakdown(type_rows)}

**安装 Top 10**

{_render_top_installed(top_resources)}

---

## 三、部门使用分析

{_render_dept_section(dept_rows, dept_totals)}

---

*由 HCT Hub 自动生成 · /admin/reports*
"""
    return {"markdown": md, "dept_tree": dept_rows, "dept_totals": dept_totals}

"use client";

/**
 * /admin/events — 操作历史
 *
 * 全量展示 UsageEvent(安装/卸载/版本切换)记录,带筛选 + 分页。
 * 筛选维度:操作类型、资源类型、关键词(用户名 / 资源名 模糊匹配)。
 */

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Skeleton } from "@/components/ui/Skeleton";
import { Pagination } from "@/components/ui/Pagination";
import { api } from "@/lib/api";

interface EventItem {
  id: number;
  user_id: number | null;
  user_name: string | null;
  event_type: string;
  skill_id: number | null;
  skill_name: string | null;
  skill_display_name: string | null;
  resource_type: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string | null;
}

interface EventsResponse {
  items: EventItem[];
  total: number;
  page: number;
  page_size: number;
}

const PAGE_SIZE = 20;

const ACTION_OPTIONS = [
  { value: "", label: "全部操作" },
  { value: "install", label: "安装" },
  { value: "uninstall", label: "卸载" },
  { value: "rollback", label: "回退" },
  { value: "unyank", label: "恢复" },
  { value: "update", label: "更新" },
];

const RESOURCE_TYPE_OPTIONS = [
  { value: "", label: "全部类型" },
  { value: "skill", label: "Skill" },
  { value: "mcp", label: "MCP" },
  { value: "plugin", label: "Plugin" },
];

/** 把 yyyy-MM-dd 转成当天起点 / 终点的 ISO 字符串(本地时区) */
function startOfDayIso(ymd: string): string | undefined {
  if (!ymd) return undefined;
  return new Date(`${ymd}T00:00:00`).toISOString();
}
function endOfDayIso(ymd: string): string | undefined {
  if (!ymd) return undefined;
  // 用次日 00:00 作为开区间右端,确保所选当天的事件全部包含
  const d = new Date(`${ymd}T00:00:00`);
  d.setDate(d.getDate() + 1);
  return d.toISOString();
}

function actionLabel(type: string): { text: string; color: string } {
  if (type === "install" || type === "mcp_install" || type === "plugin_install")
    return { text: "安装了", color: "text-emerald-600 dark:text-emerald-400" };
  if (type === "uninstall" || type === "mcp_uninstall" || type === "plugin_uninstall")
    return { text: "卸载了", color: "text-red-600 dark:text-red-400" };
  if (type === "version_yank")
    return { text: "撤回了版本", color: "text-amber-600 dark:text-amber-400" };
  if (type === "version_unyank")
    return { text: "恢复了版本", color: "text-emerald-600 dark:text-emerald-400" };
  if (type === "version_rollback")
    return { text: "回退了版本", color: "text-amber-600 dark:text-amber-400" };
  return { text: type, color: "text-[var(--text-2)]" };
}

function resourceTypeBadge(resourceType: string | null, eventType: string) {
  const t =
    resourceType ??
    (eventType.startsWith("mcp_")
      ? "mcp"
      : eventType.startsWith("plugin_")
        ? "plugin"
        : "skill");
  if (t === "mcp")
    return { label: "MCP", cls: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400" };
  if (t === "plugin")
    return { label: "Plugin", cls: "bg-fuchsia-100 text-fuchsia-700 dark:bg-fuchsia-900/30 dark:text-fuchsia-400" };
  return { label: "Skill", cls: "bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-400" };
}

function formatBeijing(iso: string | null): string {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    return new Intl.DateTimeFormat("zh-CN", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(d);
  } catch {
    return "";
  }
}

/** 从事件 metadata 中拿出资源名字 — MCP/Plugin 事件历史在 fix 之前 resource_id 是 NULL,
 *  只能依赖 metadata 里的 mcp_name / plugin_name 兜底。 */
function fallbackResourceName(item: EventItem): string | null {
  const meta = item.metadata;
  if (!meta || typeof meta !== "object") return null;
  const m = meta as Record<string, unknown>;
  return (
    (typeof m.mcp_name === "string" && m.mcp_name) ||
    (typeof m.plugin_name === "string" && m.plugin_name) ||
    (typeof m.skill_name === "string" && m.skill_name) ||
    null
  );
}

export default function AdminEventsPage() {
  const router = useRouter();
  const params = useSearchParams();

  const initialPage = Math.max(1, parseInt(params.get("page") || "1", 10) || 1);
  const initialAction = params.get("action") || "";
  const initialResourceType = params.get("resource_type") || "";
  const initialStartDate = params.get("start_date_ymd") || "";
  const initialEndDate = params.get("end_date_ymd") || "";
  const initialSearch = params.get("search") || "";

  const [page, setPage] = useState(initialPage);
  const [action, setAction] = useState(initialAction);
  const [resourceType, setResourceType] = useState(initialResourceType);
  const [startDate, setStartDate] = useState(initialStartDate);
  const [endDate, setEndDate] = useState(initialEndDate);
  const [searchInput, setSearchInput] = useState(initialSearch);
  const [search, setSearch] = useState(initialSearch);

  const [items, setItems] = useState<EventItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  // 实时搜索:输入后 300ms 内没新输入就提交,避免每个按键打一次后端
  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === search) return;
    const t = setTimeout(() => {
      setSearch(trimmed);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput, search]);

  // 把当前筛选同步到 URL,方便分享/刷新保留(日期用 yyyy-MM-dd 形式存,易读)
  useEffect(() => {
    const q = new URLSearchParams();
    if (page > 1) q.set("page", String(page));
    if (action) q.set("action", action);
    if (resourceType) q.set("resource_type", resourceType);
    if (startDate) q.set("start_date_ymd", startDate);
    if (endDate) q.set("end_date_ymd", endDate);
    if (search) q.set("search", search);
    const qs = q.toString();
    router.replace(`/admin/events${qs ? `?${qs}` : ""}`, { scroll: false });
  }, [page, action, resourceType, startDate, endDate, search, router]);

  const queryString = useMemo(() => {
    const q = new URLSearchParams({ page: String(page), page_size: String(PAGE_SIZE) });
    if (action) q.set("action", action);
    if (resourceType) q.set("resource_type", resourceType);
    if (search) q.set("search", search);
    const s = startOfDayIso(startDate);
    const e = endOfDayIso(endDate);
    if (s) q.set("start_date", s);
    if (e) q.set("end_date", e);
    return q.toString();
  }, [page, action, resourceType, startDate, endDate, search]);

  useEffect(() => {
    setLoading(true);
    api
      .get<EventsResponse>(`/api/admin/events?${queryString}`)
      .then((data) => {
        setItems(data.items);
        setTotal(data.total);
      })
      .catch(() => {
        setItems([]);
        setTotal(0);
      })
      .finally(() => setLoading(false));
  }, [queryString]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const hasFilters = Boolean(action || resourceType || startDate || endDate || search);

  const resetFilters = () => {
    setAction("");
    setResourceType("");
    setStartDate("");
    setEndDate("");
    setSearchInput("");
    setSearch("");
    setPage(1);
  };

  return (
    <div>
      <div className="flex items-end justify-between mb-6 gap-4 flex-wrap">
        <div>
          <h1 className="font-display text-[28px] text-[var(--text-0)] mb-1">操作历史</h1>
          <p className="text-[var(--text-2)] text-sm font-light">
            所有用户的安装 / 卸载 / 版本操作记录,可按类型筛选,支持关键词搜索。
          </p>
        </div>
        <div className="text-sm text-[var(--text-2)]">
          共 <span className="font-semibold text-[var(--text-0)]">{total.toLocaleString()}</span> 条记录
        </div>
      </div>

      {/* 筛选条 */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border)] rounded-xl p-4 mb-5 flex flex-wrap items-center gap-3">
        <select
          value={action}
          onChange={(e) => {
            setAction(e.target.value);
            setPage(1);
          }}
          className="px-3 py-1.5 text-[12.5px] rounded-md border border-[var(--border)] bg-[var(--bg-surface)] text-[var(--text-1)] focus:outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)] min-w-[120px]"
        >
          {ACTION_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>

        <select
          value={resourceType}
          onChange={(e) => {
            setResourceType(e.target.value);
            setPage(1);
          }}
          className="px-3 py-1.5 text-[12.5px] rounded-md border border-[var(--border)] bg-[var(--bg-surface)] text-[var(--text-1)] focus:outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)] min-w-[120px]"
        >
          {RESOURCE_TYPE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>

        <div className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] px-3 py-1.5 h-[34px] hover:border-[var(--border-accent)] focus-within:border-[var(--accent)] focus-within:ring-[3px] focus-within:ring-[var(--accent-soft)] transition-colors">
          <svg
            className={`w-3.5 h-3.5 shrink-0 ${startDate || endDate ? "text-[var(--accent)]" : "text-[var(--text-3)]"}`}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="3" y="4" width="18" height="18" rx="2" />
            <line x1="16" y1="2" x2="16" y2="6" />
            <line x1="8" y1="2" x2="8" y2="6" />
            <line x1="3" y1="10" x2="21" y2="10" />
          </svg>
          <input
            type="date"
            value={startDate}
            max={endDate || undefined}
            onChange={(e) => {
              setStartDate(e.target.value);
              setPage(1);
            }}
            aria-label="开始日期"
            className="bg-transparent border-0 outline-none text-[12.5px] text-[var(--text-1)] w-[110px] focus:ring-0"
          />
          <span className="text-[12px] text-[var(--text-3)] select-none">—</span>
          <input
            type="date"
            value={endDate}
            min={startDate || undefined}
            onChange={(e) => {
              setEndDate(e.target.value);
              setPage(1);
            }}
            aria-label="结束日期"
            className="bg-transparent border-0 outline-none text-[12.5px] text-[var(--text-1)] w-[110px] focus:ring-0"
          />
          {(startDate || endDate) && (
            <button
              type="button"
              onClick={() => {
                setStartDate("");
                setEndDate("");
                setPage(1);
              }}
              aria-label="清空日期"
              title="清空日期"
              className="ml-0.5 w-4 h-4 inline-flex items-center justify-center rounded text-[var(--text-3)] hover:text-[var(--text-1)] hover:bg-[var(--bg-muted)]"
            >
              <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                <path d="M18 6L6 18M6 6l12 12" />
              </svg>
            </button>
          )}
        </div>

        <div className="flex-1 min-w-[200px] relative">
          <svg
            className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--text-3)] pointer-events-none"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <circle cx="11" cy="11" r="7" />
            <path d="M21 21l-4.3-4.3" />
          </svg>
          <input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="搜索用户 / 操作 / 类型 / 资源名"
            className="w-full pl-8 pr-9 py-1.5 text-[12.5px] rounded-md border border-[var(--border)] bg-[var(--bg-surface)] placeholder-[var(--text-3)] focus:outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => setSearchInput("")}
              aria-label="清空搜索"
              className="absolute right-2 top-1/2 -translate-y-1/2 w-5 h-5 inline-flex items-center justify-center rounded text-[var(--text-3)] hover:text-[var(--text-1)] hover:bg-[var(--bg-muted)]"
            >
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                <path d="M18 6L6 18M6 6l12 12" />
              </svg>
            </button>
          )}
        </div>

        {hasFilters && (
          <button
            type="button"
            onClick={resetFilters}
            className="px-3 py-1.5 text-[12.5px] rounded-md border border-[var(--border)] text-[var(--text-2)] hover:bg-[var(--bg-muted)] transition-colors"
          >
            重置
          </button>
        )}
      </div>

      {/* 列表 */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border)] rounded-2xl overflow-hidden">
        {/* 表头 */}
        <div className="grid grid-cols-[180px_120px_80px_1fr_160px] gap-4 px-4 py-2.5 bg-[var(--bg-muted)] text-[11px] uppercase tracking-wider text-[var(--text-3)] font-medium border-b border-[var(--border)]">
          <span>用户</span>
          <span>操作</span>
          <span>类型</span>
          <span>资源名称</span>
          <span>时间</span>
        </div>

        {loading ? (
          <div className="divide-y divide-[var(--divider)]">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="px-4 py-3.5">
                <Skeleton className="h-5 w-full" />
              </div>
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="px-4 py-16 text-center text-sm text-[var(--text-3)]">
            {hasFilters ? "当前筛选条件下没有记录" : "暂无操作记录"}
          </div>
        ) : (
          <div className="divide-y divide-[var(--divider)]">
            {items.map((it) => {
              const action = actionLabel(it.event_type);
              const badge = resourceTypeBadge(it.resource_type, it.event_type);
              const resourceName =
                it.skill_display_name || it.skill_name || fallbackResourceName(it) || "—";
              return (
                <div
                  key={it.id}
                  className="grid grid-cols-[180px_120px_80px_1fr_160px] gap-4 items-center px-4 py-3 text-[13.5px] hover:bg-[var(--bg-hover)] transition-colors"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-7 h-7 rounded-full bg-indigo-100 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400 flex items-center justify-center text-[12px] font-semibold shrink-0">
                      {(it.user_name || "?").charAt(0)}
                    </div>
                    <span className="text-[var(--text-0)] font-medium truncate">
                      {it.user_name || "未知用户"}
                    </span>
                  </div>
                  <span className={action.color}>{action.text}</span>
                  <span>
                    <span
                      className={`inline-flex items-center text-[10.5px] font-medium px-1.5 py-0.5 rounded ${badge.cls}`}
                    >
                      {badge.label}
                    </span>
                  </span>
                  <span className="font-mono text-[12.5px] text-[var(--text-1)] truncate">
                    {resourceName}
                  </span>
                  <span className="font-mono text-[12px] text-[var(--text-2)]">
                    {formatBeijing(it.created_at)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 分页 */}
      {totalPages > 1 && (
        <div className="mt-6 flex justify-center">
          <Pagination page={page} totalPages={totalPages} onChange={setPage} />
        </div>
      )}
    </div>
  );
}

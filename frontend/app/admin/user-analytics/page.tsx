"use client";

import { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { AuthGuard } from "@/components/auth/AuthGuard";

/* ── Types ── */
interface InstalledSkill {
  skill_name: string;
  display_name: string;
  version: string | null;
  source: string;
  installed_at: string | null;
}

interface InstalledOther {
  name: string;
  display_name: string;
  version: string | null;
  source: string;
  client?: string | null;
  installed_at: string | null;
}

interface AnalyticsUser {
  id: number;
  name: string;
  avatar_url: string | null;
  role: string;
  installed_skills: InstalledSkill[];
  installed_mcps: InstalledOther[];
  installed_plugins: InstalledOther[];
  last_login_at: string | null;
}

/* ── Helpers ── */
function getInitial(name: string): string {
  return name.charAt(0);
}

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/* ── Avatar Gradient Palettes ── */
const AVATAR_GRADIENTS = [
  "from-indigo-500 to-purple-500",
  "from-emerald-500 to-teal-500",
  "from-amber-500 to-orange-500",
  "from-rose-500 to-pink-500",
  "from-sky-500 to-cyan-500",
];

function getAvatarGradient(id: number): string {
  return AVATAR_GRADIENTS[id % AVATAR_GRADIENTS.length];
}

interface RowItem {
  name: string;
  display_name: string;
  version: string | null;
  source: string;
  client?: string | null;
  installed_at: string | null;
  link: string;
}

function ResourceSection({
  title,
  badgeCls,
  emptyHint,
  items,
}: {
  title: string;
  badgeCls: string;
  emptyHint: string;
  items: RowItem[];
}) {
  return (
    <div>
      <div className="flex items-center gap-2 mb-2">
        <span className={`text-xs font-semibold px-2 py-0.5 rounded ${badgeCls}`}>
          {title}
        </span>
        <span className="text-xs text-[var(--text-3)]">共 {items.length} 项</span>
      </div>
      {items.length === 0 ? (
        <div className="text-xs text-[var(--text-3)] py-2">{emptyHint}</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="text-left pb-2 pr-4 text-xs font-medium text-[var(--text-3)] uppercase tracking-wider">名称</th>
                <th className="text-left pb-2 pr-4 text-xs font-medium text-[var(--text-3)] uppercase tracking-wider">版本</th>
                <th className="text-left pb-2 pr-4 text-xs font-medium text-[var(--text-3)] uppercase tracking-wider">客户端</th>
                <th className="text-left pb-2 pr-4 text-xs font-medium text-[var(--text-3)] uppercase tracking-wider">安装日期</th>
                <th className="text-left pb-2 pr-4 text-xs font-medium text-[var(--text-3)] uppercase tracking-wider">来源</th>
                <th className="text-left pb-2 text-xs font-medium text-[var(--text-3)] uppercase tracking-wider">操作</th>
              </tr>
            </thead>
            <tbody>
              {items.map((it) => (
                <tr key={`${title}-${it.name}-${it.client || ""}`} className="border-t border-[var(--divider)]">
                  <td className="py-2 pr-4">
                    <span className="font-medium text-[var(--text-0)]">{it.display_name}</span>
                    <span className="ml-1.5 text-xs text-[var(--text-3)] font-mono">{it.name}</span>
                  </td>
                  <td className="py-2 pr-4 font-mono text-[var(--text-1)]">{it.version || "---"}</td>
                  <td className="py-2 pr-4 text-[var(--text-2)] text-xs">{it.client || "---"}</td>
                  <td className="py-2 pr-4 text-[var(--text-2)]">{it.installed_at ? formatDateTime(it.installed_at) : "---"}</td>
                  <td className="py-2 pr-4">
                    <span
                      className={`inline-block px-1.5 py-0.5 text-[11px] font-medium rounded ${
                        it.source === "cli"
                          ? "bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-400"
                          : "bg-[var(--bg-muted)] text-[var(--text-2)]"
                      }`}
                    >
                      {it.source === "cli" ? "CLI" : "Web"}
                    </span>
                  </td>
                  <td className="py-2">
                    <Link href={it.link} className="text-xs text-[var(--accent)] hover:text-[var(--accent-hover)] hover:underline">
                      查看
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* ── Component ── */
export default function UserAnalyticsPage() {
  useAuth();
  const [users, setUsers] = useState<AnalyticsUser[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [expandedId, setExpandedId] = useState<number | null>(null);

  useEffect(() => {
    setLoading(true);
    api.get<{ items: AnalyticsUser[]; total: number }>("/api/admin/users?page=1&page_size=100")
      .then((data) => {
        setUsers(data.items);
        setTotal(data.total);
      })
      .catch(() => {
        setUsers([]);
        setTotal(0);
      })
      .finally(() => setLoading(false));
  }, []);

  const filteredUsers = useMemo(() => {
    if (!search.trim()) return users;
    const q = search.toLowerCase();
    return users.filter((u) => u.name.toLowerCase().includes(q));
  }, [users, search]);

  const activeUsers7d = useMemo(() => {
    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    return users.filter((u) => u.last_login_at && new Date(u.last_login_at).getTime() > sevenDaysAgo).length;
  }, [users]);

  const avgInstalls = useMemo(() => {
    if (users.length === 0) return 0;
    const totalInstalls = users.reduce(
      (sum, u) =>
        sum +
        (u.installed_skills?.length || 0) +
        (u.installed_mcps?.length || 0) +
        (u.installed_plugins?.length || 0),
      0,
    );
    return totalInstalls / users.length;
  }, [users]);

  const totalCounts = useMemo(() => {
    return users.reduce(
      (acc, u) => ({
        skills: acc.skills + (u.installed_skills?.length || 0),
        mcps: acc.mcps + (u.installed_mcps?.length || 0),
        plugins: acc.plugins + (u.installed_plugins?.length || 0),
      }),
      { skills: 0, mcps: 0, plugins: 0 },
    );
  }, [users]);

  const toggleExpand = (id: number) => {
    setExpandedId((prev) => (prev === id ? null : id));
  };

  return (
    <AuthGuard requireAdmin>
      <div className="max-w-[1100px] mx-auto px-6 md:px-10 py-10">
        {/* Header */}
        <h1 className="font-display text-[28px] text-[var(--text-0)] mb-1">
          用户行为分析
        </h1>
        <p className="text-[var(--text-2)] text-sm font-light mb-3">
          查看用户安装的 Skill 、MCP、 Plugin 和使用活跃度。
        </p>
        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-3)] mb-6">
          <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-400">
            Skill {totalCounts.skills}
          </span>
          <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400">
            MCP {totalCounts.mcps}
          </span>
          <span className="px-2 py-0.5 rounded bg-fuchsia-100 text-fuchsia-700 dark:bg-fuchsia-900/30 dark:text-fuchsia-400">
            Plugin {totalCounts.plugins}
          </span>
          <span className="text-[var(--text-3)]">·</span>
          <span>统计基于 resource_installs 表(Skill / MCP / Plugin 全量)</span>
        </div>

        {/* Stats Summary */}
        {!loading && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
            {[
              {
                label: "总用户数",
                value: total,
                icon: (
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 0 0 2.625.372 9.337 9.337 0 0 0 4.121-.952 4.125 4.125 0 0 0-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 0 1 8.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0 1 11.964-3.07M12 6.375a3.375 3.375 0 1 1-6.75 0 3.375 3.375 0 0 1 6.75 0Zm8.25 2.25a2.625 2.625 0 1 1-5.25 0 2.625 2.625 0 0 1 5.25 0Z" />
                  </svg>
                ),
                color: "text-indigo-600 dark:text-indigo-400",
                bg: "bg-indigo-50 dark:bg-indigo-900/20",
              },
              {
                label: "活跃用户（7天）",
                value: activeUsers7d,
                icon: (
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 13.5l10.5-11.25L12 10.5h8.25L9.75 21.75 12 13.5H3.75z" />
                  </svg>
                ),
                color: "text-emerald-600 dark:text-emerald-400",
                bg: "bg-emerald-50 dark:bg-emerald-900/20",
              },
              {
                label: "人均安装数",
                value: avgInstalls.toFixed(1),
                icon: (
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 0 1 3 19.875v-6.75ZM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 0 1-1.125-1.125V8.625ZM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 0 1-1.125-1.125V4.125Z" />
                  </svg>
                ),
                color: "text-amber-600 dark:text-amber-400",
                bg: "bg-amber-50 dark:bg-amber-900/20",
              },
            ].map((stat) => (
              <div
                key={stat.label}
                className="border border-[var(--border)] rounded-xl p-5 bg-[var(--bg-surface)]"
              >
                <div className="flex items-center gap-3 mb-3">
                  <div className={`w-9 h-9 rounded-lg ${stat.bg} ${stat.color} flex items-center justify-center`}>
                    {stat.icon}
                  </div>
                  <span className="text-sm text-[var(--text-2)]">{stat.label}</span>
                </div>
                <div className="text-2xl font-semibold text-[var(--text-0)]">
                  {stat.value}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Search */}
        <div className="mb-6">
          <div className="relative max-w-sm">
            <svg
              className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-3)]"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
            </svg>
            <input
              type="text"
              placeholder="按姓名或部门筛选..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 text-sm border border-[var(--border)] rounded-xl bg-[var(--bg-surface)] text-[var(--text-0)] placeholder:text-[var(--text-3)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] focus:border-transparent transition-shadow"
            />
          </div>
        </div>

        {/* User List */}
        {loading ? (
          <div className="space-y-3">
            {[...Array(5)].map((_, i) => (
              <div key={i} className="h-16 w-full rounded-xl bg-[var(--bg-muted)] animate-pulse" />
            ))}
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="text-center py-16 text-[var(--text-3)] border border-dashed border-[var(--border)] rounded-xl">
            暂无匹配用户
          </div>
        ) : (
          <div className="space-y-2">
            {filteredUsers.map((user) => {
              const isExpanded = expandedId === user.id;
              return (
                <div
                  key={user.id}
                  className="border border-[var(--border)] rounded-xl bg-[var(--bg-surface)] overflow-hidden transition-shadow hover:shadow-[var(--card-shadow)]"
                >
                  {/* Row */}
                  <button
                    onClick={() => toggleExpand(user.id)}
                    className="w-full flex items-center gap-4 px-5 py-4 text-left cursor-pointer"
                  >
                    {/* Avatar */}
                    {user.avatar_url ? (
                      <img
                        src={user.avatar_url}
                        alt={user.name}
                        className="w-10 h-10 rounded-full object-cover flex-shrink-0"
                      />
                    ) : (
                      <div
                        className={`w-10 h-10 rounded-full bg-gradient-to-br ${getAvatarGradient(user.id)} flex items-center justify-center flex-shrink-0`}
                      >
                        <span className="text-white text-sm font-semibold">
                          {getInitial(user.name)}
                        </span>
                      </div>
                    )}

                    {/* Info */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-[var(--text-0)] truncate">
                          {user.name}
                        </span>
                        <span className="text-xs text-[var(--text-3)] bg-[var(--bg-muted)] px-2 py-0.5 rounded-md">
                          {user.role === 'super_admin' ? '超级管理员' : user.role === 'admin' ? '管理员' : '普通用户'}
                        </span>
                      </div>
                      <div className="text-xs text-[var(--text-3)] mt-0.5">
                        最后活跃 {user.last_login_at ? formatDateTime(user.last_login_at) : '从未登录'}
                      </div>
                    </div>

                    {/* Installed count */}
                    <div className="text-right flex-shrink-0">
                      <div className="text-lg font-semibold text-[var(--text-0)]">
                        {(user.installed_skills?.length || 0) +
                          (user.installed_mcps?.length || 0) +
                          (user.installed_plugins?.length || 0)}
                      </div>
                      <div className="text-xs text-[var(--text-3)]">已安装</div>
                    </div>

                    {/* Expand icon */}
                    <svg
                      className={`w-5 h-5 text-[var(--text-3)] transition-transform flex-shrink-0 ${isExpanded ? "rotate-180" : ""}`}
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={2}
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" />
                    </svg>
                  </button>

                  {/* Expanded detail */}
                  {isExpanded && (
                    <div className="border-t border-[var(--divider)] px-5 py-4 bg-[var(--bg-muted)]/30 space-y-5">
                      {/* Skills section */}
                      <ResourceSection
                        title="已安装 Skill"
                        emptyHint="该用户没有安装任何 Skill"
                        badgeCls="bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-400"
                        items={(user.installed_skills || []).map((s) => ({
                          name: s.skill_name,
                          display_name: s.display_name,
                          version: s.version,
                          source: s.source,
                          installed_at: s.installed_at,
                          link: `/skills/${s.skill_name}`,
                        }))}
                      />

                      {/* MCP section */}
                      <ResourceSection
                        title="已安装 MCP"
                        emptyHint="该用户没有部署任何 MCP"
                        badgeCls="bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400"
                        items={(user.installed_mcps || []).map((m) => ({
                          name: m.name,
                          display_name: m.display_name,
                          version: m.version,
                          source: m.source,
                          client: m.client,
                          installed_at: m.installed_at,
                          link: `/mcp/${m.name}`,
                        }))}
                      />

                      {/* Plugin section */}
                      <ResourceSection
                        title="已安装 Plugin"
                        emptyHint="该用户没有安装任何 Plugin"
                        badgeCls="bg-fuchsia-100 text-fuchsia-700 dark:bg-fuchsia-900/30 dark:text-fuchsia-400"
                        items={(user.installed_plugins || []).map((p) => ({
                          name: p.name,
                          display_name: p.display_name,
                          version: p.version,
                          source: p.source,
                          client: p.client,
                          installed_at: p.installed_at,
                          link: `/plugins/${p.name}`,
                        }))}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </AuthGuard>
  );
}

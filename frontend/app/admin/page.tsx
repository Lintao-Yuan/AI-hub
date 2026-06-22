"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import type { Skill, PagedResponse, McpListResponse, PluginListResponse } from "@/lib/types";

/* ------------------------------------------------------------------ */
/*  Stats card icon SVGs                                               */
/* ------------------------------------------------------------------ */

function IconSkills() {
  return (
    <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </svg>
  );
}

function IconUsers() {
  return (
    <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  );
}

function IconDownloads() {
  return (
    <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </svg>
  );
}

function IconToday() {
  return (
    <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" />
      <polyline points="12 6 12 12 16 14" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/*  Status helpers                                                     */
/* ------------------------------------------------------------------ */

function statusBadge(status: string) {
  if (status === "published")
    return "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400";
  if (status === "draft")
    return "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400";
  if (status === "pending_review")
    return "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400";
  return "bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-500";
}

const STATUS_CN: Record<string, string> = {
  published: "已发布",
  draft: "草稿",
  pending_review: "待审核",
  rejected: "已拒绝",
  archived: "已归档",
};

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

export default function AdminDashboardPage() {
  const [skillCount, setSkillCount] = useState(0);
  const [mcpCount, setMcpCount] = useState(0);
  const [mcpInstalls, setMcpInstalls] = useState(0);
  const [pluginCount, setPluginCount] = useState(0);
  const [pluginInstalls, setPluginInstalls] = useState(0);
  const [userCount, setUserCount] = useState(0);
  const [totalInstalls, setTotalInstalls] = useState(0);
  const [topSkills, setTopSkills] = useState<{ name: string; displayName: string; installs: number; category: string }[]>([]);
  const [topMcps, setTopMcps] = useState<{ name: string; displayName: string; installs: number; category: string }[]>([]);
  const [topPlugins, setTopPlugins] = useState<{ name: string; displayName: string; installs: number; category: string }[]>([]);
  const [trend, setTrend] = useState<number[]>([]);
  const [trendDatesData, setTrendDatesData] = useState<string[]>([]);
  const [trendSkills, setTrendSkills] = useState<number[]>([]);
  const [trendMcps, setTrendMcps] = useState<number[]>([]);
  const [trendPlugins, setTrendPlugins] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      try {
        const [skillsRes, mcpsRes, pluginsRes, usersRes] = await Promise.allSettled([
          api.get<PagedResponse<Skill>>("/api/skills?page=1&page_size=100&view=all"),
          api.get<McpListResponse>("/api/mcp?page_size=100&view=all"),
          api.get<PluginListResponse>("/api/plugin?page_size=100&status=published&view=all"),
          api.get<PagedResponse<unknown>>("/api/admin/users?page=1&page_size=1"),
        ]);

        if (cancelled) return;

        // Skills count + installs + top 10
        if (skillsRes.status === "fulfilled") {
          const all = skillsRes.value;
          setSkillCount(all.total || all.items.length);
          const sum = all.items.reduce((s, sk) => s + (sk.install_count || 0), 0);
          setTotalInstalls(sum);
          const sorted = [...all.items].sort((a, b) => b.install_count - a.install_count).slice(0, 10);
          setTopSkills(sorted.map((s) => ({
            name: s.name,
            displayName: s.display_name,
            installs: s.install_count,
            category: (s.tags && s.tags[0]) || "—",
          })));
        }

        // Users count
        if (usersRes.status === "fulfilled") {
          setUserCount((usersRes.value as any).total || 0);
        }

        // MCP count + installs + top 10
        if (mcpsRes.status === "fulfilled") {
          const m = mcpsRes.value;
          setMcpCount(m.total || m.items.length);
          setMcpInstalls(m.items.reduce((s, x) => s + (x.install_count || 0), 0));
          const sorted = [...m.items].sort((a, b) => b.install_count - a.install_count).slice(0, 10);
          setTopMcps(
            sorted.map((x) => ({
              name: x.name,
              displayName: x.display_name,
              installs: x.install_count,
              category: (x.spec as { category?: string }).category || "—",
            }))
          );
        }

        // Plugin count + installs + top 10
        if (pluginsRes.status === "fulfilled") {
          const p = pluginsRes.value;
          setPluginCount(p.total || p.items.length);
          setPluginInstalls(p.items.reduce((s, x) => s + (x.install_count || 0), 0));
          const sorted = [...p.items].sort((a, b) => b.install_count - a.install_count).slice(0, 10);
          setTopPlugins(
            sorted.map((x) => ({
              name: x.name,
              displayName: x.display_name,
              installs: x.install_count,
              category: x.spec.category || "—",
            }))
          );
        }

        // Trend: fetch daily install counts from backend (skills + mcps + plugins)
        try {
          const t = await api.get<{ dates: string[]; skills: number[]; mcps: number[]; plugins: number[] }>(
            "/api/admin/install-trend?days=7"
          );
          // Combined per-day total for the line chart
          setTrend(t.skills.map((s, i) => s + (t.mcps[i] || 0) + (t.plugins?.[i] || 0)));
          setTrendDatesData(t.dates);
          setTrendSkills(t.skills);
          setTrendMcps(t.mcps);
          setTrendPlugins(t.plugins ?? new Array(t.dates.length).fill(0));
        } catch {
          setTrend(new Array(7).fill(0));
        }
      } catch {
        // Silently fail — show 0s
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => { cancelled = true; };
  }, []);

  function trendDates(): string[] {
    const out: string[] = [];
    const today = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      out.push(`${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}`);
    }
    return out;
  }

  const trendMax = Math.max(...trend, 1);
  const dates = trendDatesData.length === trend.length ? trendDatesData : trendDates();

  /* ---------- stats card data ---------- */

  const cards = [
    { label: "Skill 总数", value: skillCount, icon: <IconSkills />, color: "text-indigo-500 bg-indigo-50 dark:bg-indigo-900/20" },
    { label: "MCP 总数", value: mcpCount, icon: <IconSkills />, color: "text-emerald-500 bg-emerald-50 dark:bg-emerald-900/20" },
    { label: "Plugin 总数", value: pluginCount, icon: <IconSkills />, color: "text-fuchsia-500 bg-fuchsia-50 dark:bg-fuchsia-900/20" },
    { label: "注册用户", value: userCount, icon: <IconUsers />, color: "text-cyan-500 bg-cyan-50 dark:bg-cyan-900/20" },
    { label: "Skill 安装", value: totalInstalls, icon: <IconDownloads />, color: "text-violet-500 bg-violet-50 dark:bg-violet-900/20" },
    { label: "MCP 部署", value: mcpInstalls, icon: <IconDownloads />, color: "text-amber-500 bg-amber-50 dark:bg-amber-900/20" },
    { label: "Plugin 部署", value: pluginInstalls, icon: <IconDownloads />, color: "text-rose-500 bg-rose-50 dark:bg-rose-900/20" },
  ];

  /* ---------- render ---------- */

  return (
    <div>
      <h1 className="font-display text-[28px] text-[var(--text-0)] mb-1">仪表盘</h1>
      <p className="text-[var(--text-2)] text-sm font-light mb-8">
        HCT Hub 运营数据总览(Skill · MCP · Plugin · 用户)。
      </p>

      {/* ---- Stats Cards ---- */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-10">
        {cards.map((c) => (
          <div
            key={c.label}
            className="rounded-2xl border border-[var(--border)] bg-[var(--bg-surface)] p-5 md:p-6"
          >
            <div className={`flex items-center justify-center w-12 h-12 rounded-xl ${c.color}`}>
              {c.icon}
            </div>
            <div className="mt-5">
              <span className="text-sm text-[var(--text-2)]">{c.label}</span>
              {loading ? (
                <div className="h-9 w-24 rounded-md bg-[var(--bg-muted)] animate-pulse mt-2" />
              ) : (
                <h4 className="mt-2 text-[24px] font-bold text-[var(--text-0)] tabular-nums leading-none">
                  {c.value.toLocaleString()}
                </h4>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* ---- 近 7 天安装趋势 ---- */}
      <section className="mb-10">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-[var(--text-0)]">近 7 天安装趋势</h2>
          <div className="flex items-center gap-4 text-xs text-[var(--text-2)]">
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-sm bg-indigo-500" /> Skill
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-sm bg-emerald-500" /> MCP
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-sm bg-fuchsia-500" /> Plugin
            </span>
          </div>
        </div>
        <div className="bg-[var(--bg-surface)] border border-[var(--border)] rounded-2xl p-6 md:p-6">
          {trend.every((v) => v === 0) ? (
            <div className="h-[220px] flex items-center justify-center text-sm text-[var(--text-3)]">
              暂无安装数据
            </div>
          ) : (
            <div className="flex items-end gap-3 h-[220px]">
              {trend.map((val, i) => {
                const skillsVal = trendSkills[i] ?? 0;
                const mcpsVal = trendMcps[i] ?? 0;
                const pluginsVal = trendPlugins[i] ?? 0;
                const total = skillsVal + mcpsVal + pluginsVal;
                // skills 在下、mcp 中间、plugin 最上,叠加成总高度
                const skillsHeight = (skillsVal / trendMax) * 100;
                const mcpsHeight = (mcpsVal / trendMax) * 100;
                const pluginsHeight = (pluginsVal / trendMax) * 100;
                return (
                  <div key={i} className="flex-1 flex flex-col items-center gap-2 h-full">
                    <span className="text-xs font-semibold text-[var(--text-1)]">
                      {total}
                    </span>
                    <div className="w-full flex-1 flex items-end justify-center">
                      <div className="w-full max-w-[48px] flex flex-col justify-end h-full">
                        {/* Plugin 段(最上,圆角顶部) */}
                        {pluginsVal > 0 && (
                          <div
                            className="w-full bg-fuchsia-500 rounded-t-md hover:opacity-80 transition-opacity"
                            style={{ height: `${pluginsHeight}%` }}
                            title={`Plugin 部署: ${pluginsVal}`}
                          />
                        )}
                        {/* MCP 段(中间) */}
                        {mcpsVal > 0 && (
                          <div
                            className={`w-full bg-emerald-500 hover:opacity-80 transition-opacity ${
                              pluginsVal === 0 ? "rounded-t-md" : ""
                            }`}
                            style={{ height: `${mcpsHeight}%` }}
                            title={`MCP 部署: ${mcpsVal}`}
                          />
                        )}
                        {/* Skills 段(在下) */}
                        {skillsVal > 0 && (
                          <div
                            className={`w-full bg-indigo-500 hover:opacity-80 transition-opacity ${
                              pluginsVal === 0 && mcpsVal === 0 ? "rounded-t-md" : ""
                            }`}
                            style={{ height: `${skillsHeight}%` }}
                            title={`Skill 安装: ${skillsVal}`}
                          />
                        )}
                        {total === 0 && (
                          <div className="w-full" style={{ height: "100%" }} />
                        )}
                      </div>
                    </div>
                    <span className="text-[11px] text-[var(--text-3)] mt-1">{dates[i]}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* ---- Top 10 row: Skills + MCP + Plugins side-by-side ---- */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
        {/* -- Top 10 热门 Skills -- */}
        <section>
          <h2 className="text-lg font-semibold text-[var(--text-0)] mb-4">Top 10 热门 Skill</h2>
          <div className="bg-[var(--bg-surface)] border border-[var(--border)] rounded-2xl overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-[var(--bg-muted)]">
                  <th className="text-left px-4 py-3 font-medium text-[var(--text-2)] w-12">排名</th>
                  <th className="text-left px-4 py-3 font-medium text-[var(--text-2)]">Skill 名称</th>
                  <th className="text-right px-4 py-3 font-medium text-[var(--text-2)]">部署量</th>
                  <th className="text-center px-4 py-3 font-medium text-[var(--text-2)]">分类</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  [...Array(5)].map((_, i) => (
                    <tr key={i} className="border-t border-[var(--divider)]">
                      <td className="px-4 py-3"><div className="h-4 w-6 rounded bg-[var(--bg-muted)] animate-pulse" /></td>
                      <td className="px-4 py-3"><div className="h-4 w-32 rounded bg-[var(--bg-muted)] animate-pulse" /></td>
                      <td className="px-4 py-3 text-right"><div className="h-4 w-16 rounded bg-[var(--bg-muted)] animate-pulse ml-auto" /></td>
                      <td className="px-4 py-3 text-center"><div className="h-4 w-14 rounded bg-[var(--bg-muted)] animate-pulse mx-auto" /></td>
                    </tr>
                  ))
                ) : topSkills.length === 0 ? (
                  <tr><td colSpan={4} className="px-4 py-8 text-center text-sm text-[var(--text-3)]">暂无数据</td></tr>
                ) : (
                  topSkills.map((row, idx) => {
                    const rank = idx + 1;
                    const isTop3 = rank <= 3;
                    return (
                      <tr key={row.name} className="border-t border-[var(--divider)] hover:bg-[var(--bg-hover)] transition-colors">
                        <td className="px-4 py-3">
                          <span className={`inline-flex items-center justify-center w-6 h-6 rounded-md text-xs font-bold ${
                            isTop3
                              ? "bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-400"
                              : "text-[var(--text-3)]"
                          }`}>
                            {rank}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <Link
                            href={`/skills/${row.name}`}
                            className="font-medium text-[var(--text-0)] hover:underline"
                          >
                            {row.displayName}
                          </Link>
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-[var(--text-1)]">
                          {row.installs.toLocaleString()}
                        </td>
                        <td className="px-4 py-3 text-center text-xs text-[var(--text-2)]">
                          {row.category}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* -- Top 10 热门 MCP -- */}
        <section>
          <h2 className="text-lg font-semibold text-[var(--text-0)] mb-4">Top 10 热门 MCP</h2>
          <div className="bg-[var(--bg-surface)] border border-[var(--border)] rounded-2xl overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-[var(--bg-muted)]">
                  <th className="text-left px-4 py-3 font-medium text-[var(--text-2)] w-12">排名</th>
                  <th className="text-left px-4 py-3 font-medium text-[var(--text-2)]">MCP 名称</th>
                  <th className="text-right px-4 py-3 font-medium text-[var(--text-2)]">部署量</th>
                  <th className="text-center px-4 py-3 font-medium text-[var(--text-2)]">分类</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  [...Array(5)].map((_, i) => (
                    <tr key={i} className="border-t border-[var(--divider)]">
                      <td className="px-4 py-3"><div className="h-4 w-6 rounded bg-[var(--bg-muted)] animate-pulse" /></td>
                      <td className="px-4 py-3"><div className="h-4 w-32 rounded bg-[var(--bg-muted)] animate-pulse" /></td>
                      <td className="px-4 py-3 text-right"><div className="h-4 w-16 rounded bg-[var(--bg-muted)] animate-pulse ml-auto" /></td>
                      <td className="px-4 py-3 text-center"><div className="h-4 w-14 rounded bg-[var(--bg-muted)] animate-pulse mx-auto" /></td>
                    </tr>
                  ))
                ) : topMcps.length === 0 ? (
                  <tr><td colSpan={4} className="px-4 py-8 text-center text-sm text-[var(--text-3)]">暂无数据</td></tr>
                ) : (
                  topMcps.map((row, idx) => {
                    const rank = idx + 1;
                    const isTop3 = rank <= 3;
                    return (
                      <tr key={row.name} className="border-t border-[var(--divider)] hover:bg-[var(--bg-hover)] transition-colors">
                        <td className="px-4 py-3">
                          <span className={`inline-flex items-center justify-center w-6 h-6 rounded-md text-xs font-bold ${
                            isTop3
                              ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400"
                              : "text-[var(--text-3)]"
                          }`}>
                            {rank}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <Link
                            href={`/mcp/${row.name}`}
                            className="font-medium text-[var(--text-0)] hover:underline"
                          >
                            {row.displayName}
                          </Link>
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-[var(--text-1)]">
                          {row.installs.toLocaleString()}
                        </td>
                        <td className="px-4 py-3 text-center text-xs text-[var(--text-2)]">
                          {row.category}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* -- Top 10 热门 Plugin -- */}
        <section>
          <h2 className="text-lg font-semibold text-[var(--text-0)] mb-4">Top 10 热门 Plugin</h2>
          <div className="bg-[var(--bg-surface)] border border-[var(--border)] rounded-2xl overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-[var(--bg-muted)]">
                  <th className="text-left px-4 py-3 font-medium text-[var(--text-2)] w-12">排名</th>
                  <th className="text-left px-4 py-3 font-medium text-[var(--text-2)]">Plugin 名称</th>
                  <th className="text-right px-4 py-3 font-medium text-[var(--text-2)]">部署量</th>
                  <th className="text-center px-4 py-3 font-medium text-[var(--text-2)]">分类</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  [...Array(5)].map((_, i) => (
                    <tr key={i} className="border-t border-[var(--divider)]">
                      <td className="px-4 py-3"><div className="h-4 w-6 rounded bg-[var(--bg-muted)] animate-pulse" /></td>
                      <td className="px-4 py-3"><div className="h-4 w-32 rounded bg-[var(--bg-muted)] animate-pulse" /></td>
                      <td className="px-4 py-3 text-right"><div className="h-4 w-16 rounded bg-[var(--bg-muted)] animate-pulse ml-auto" /></td>
                      <td className="px-4 py-3 text-center"><div className="h-4 w-14 rounded bg-[var(--bg-muted)] animate-pulse mx-auto" /></td>
                    </tr>
                  ))
                ) : topPlugins.length === 0 ? (
                  <tr><td colSpan={4} className="px-4 py-8 text-center text-sm text-[var(--text-3)]">暂无数据</td></tr>
                ) : (
                  topPlugins.map((row, idx) => {
                    const rank = idx + 1;
                    const isTop3 = rank <= 3;
                    return (
                      <tr key={row.name} className="border-t border-[var(--divider)] hover:bg-[var(--bg-hover)] transition-colors">
                        <td className="px-4 py-3">
                          <span className={`inline-flex items-center justify-center w-6 h-6 rounded-md text-xs font-bold ${
                            isTop3
                              ? "bg-fuchsia-100 text-fuchsia-700 dark:bg-fuchsia-900/30 dark:text-fuchsia-400"
                              : "text-[var(--text-3)]"
                          }`}>
                            {rank}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <Link
                            href={`/plugins/${row.name}`}
                            className="font-medium text-[var(--text-0)] hover:underline"
                          >
                            {row.displayName}
                          </Link>
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-[var(--text-1)]">
                          {row.installs.toLocaleString()}
                        </td>
                        <td className="px-4 py-3 text-center text-xs text-[var(--text-2)]">
                          {row.category}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}

"use client";

import { useEffect, useState, useMemo } from "react";
import { api } from "@/lib/api";
import { ResourceAdminTabs } from "@/components/admin/ResourceAdminTabs";
import type { Skill, PagedResponse } from "@/lib/types";

/* ------------------------------------------------------------------ */
/*  Types                                                             */
/* ------------------------------------------------------------------ */

interface SkillRow {
  id: number;
  name: string;
  displayName: string;
  installs: number;
  lastInstall: string;
  status: string;
  category: string;
}

/* ------------------------------------------------------------------ */
/*  Status helpers                                                    */
/* ------------------------------------------------------------------ */

const STATUS_CN: Record<string, string> = {
  published: "已发布",
  draft: "草稿",
  pending_review: "待审核",
  rejected: "已拒绝",
  archived: "已归档",
};

function statusBadge(status: string) {
  if (status === "published")
    return "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400";
  if (status === "draft")
    return "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400";
  if (status === "pending_review")
    return "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400";
  return "bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-500";
}

/* ------------------------------------------------------------------ */
/*  Component                                                         */
/* ------------------------------------------------------------------ */

export default function SkillAnalyticsPage() {
  const [skills, setSkills] = useState<SkillRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [sortAsc, setSortAsc] = useState(false);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);

      try {
        const res = await api.get<PagedResponse<Skill>>("/api/admin/skills?page=1&page_size=100");
        if (cancelled) return;
        const rows: SkillRow[] = res.items.map((s) => ({
          id: s.id,
          name: s.name,
          displayName: s.display_name,
          installs: s.install_count,
          lastInstall: s.updated_at,
          status: s.status,
          category: (s.tags && s.tags[0]) || "—",
        }));
        setSkills(rows);
      } catch {
        if (!cancelled) {
          setSkills([]);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => { cancelled = true; };
  }, []);

  /* ---------- derived data ---------- */

  const filtered = useMemo(() => {
    let list = [...skills];
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.displayName.toLowerCase().includes(q)
      );
    }
    list.sort((a, b) => (sortAsc ? a.installs - b.installs : b.installs - a.installs));
    return list;
  }, [skills, search, sortAsc]);

  /* ---------- render ---------- */

  return (
    <div>
      <ResourceAdminTabs
        title="Skills"
        description="查看每个 Skill 的安装详情和用户分布。"
        tabs={[
          { href: "/admin/skills", label: "列表 / 审核" },
          { href: "/admin/skill-analytics", label: "分析" },
        ]}
      />

      {/* Search + sort */}
      <div className="flex flex-col sm:flex-row gap-3 mb-5">
        <div className="relative flex-1">
          <svg
            viewBox="0 0 20 20"
            className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-3)]"
            fill="currentColor"
          >
            <path
              fillRule="evenodd"
              d="M9 3.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11ZM2 9a7 7 0 1 1 12.452 4.391l3.328 3.329a.75.75 0 1 1-1.06 1.06l-3.329-3.328A7 7 0 0 1 2 9Z"
              clipRule="evenodd"
            />
          </svg>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索 Skill 名称..."
            className="w-full pl-9 pr-4 py-2 text-sm rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] text-[var(--text-0)] placeholder:text-[var(--text-3)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] focus:border-transparent transition-shadow"
          />
        </div>
        <button
          onClick={() => setSortAsc((v) => !v)}
          className="px-4 py-2 text-sm rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] text-[var(--text-2)] hover:bg-[var(--bg-hover)] transition-colors shrink-0"
        >
          安装量 {sortAsc ? "↑ 升序" : "↓ 降序"}
        </button>
      </div>

      {/* Table */}
      {loading ? (
        <div className="space-y-3">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="h-12 w-full rounded-lg bg-[var(--bg-muted)] animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-16 text-[var(--text-3)] border border-dashed border-[var(--border)] rounded-xl">
          无匹配 Skill
        </div>
      ) : (
        <div className="border border-[var(--border)] rounded-xl overflow-hidden bg-[var(--bg-surface)] shadow-[var(--card-shadow)]">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-[var(--bg-muted)]">
                <th className="w-8 px-4 py-3" />
                <th className="text-left px-4 py-3 font-medium text-[var(--text-2)]">Skill 名称</th>
                <th className="text-right px-4 py-3 font-medium text-[var(--text-2)]">安装量</th>
                <th className="text-left px-4 py-3 font-medium text-[var(--text-2)]">最近安装</th>
                <th className="text-center px-4 py-3 font-medium text-[var(--text-2)]">状态</th>
                <th className="text-center px-4 py-3 font-medium text-[var(--text-2)]">分类</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((skill) => {
                const isOpen = expandedId === skill.id;
                return (
                  <SkillTableRow
                    key={skill.id}
                    skill={skill}
                    isOpen={isOpen}
                    onToggle={() => setExpandedId(isOpen ? null : skill.id)}
                  />
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Summary */}
      {!loading && filtered.length > 0 && (
        <p className="mt-4 text-xs text-[var(--text-3)]">
          共 {filtered.length} 个 Skill，总安装量 {filtered.reduce((s, sk) => s + sk.installs, 0).toLocaleString()}
        </p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  SkillTableRow (with expandable detail)                            */
/* ------------------------------------------------------------------ */

function SkillTableRow({
  skill,
}: {
  skill: SkillRow;
  isOpen: boolean;
  onToggle: () => void;
}) {
  return (
    <>
      {/* Main row */}
      <tr
        className="border-t border-[var(--divider)] hover:bg-[var(--bg-hover)] transition-colors"
      >
        <td className="px-4 py-3" />
        <td className="px-4 py-3">
          <div className="font-medium text-[var(--text-0)]">{skill.displayName}</div>
          <div className="text-[11px] text-[var(--text-3)] font-mono">{skill.name}</div>
        </td>
        <td className="px-4 py-3 text-right font-mono text-[var(--text-1)]">
          {skill.installs.toLocaleString()}
        </td>
        <td className="px-4 py-3 text-[var(--text-2)] text-xs">
          {skill.lastInstall ? new Date(skill.lastInstall).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }) : '---'}
        </td>
        <td className="px-4 py-3 text-center">
          <span className={`inline-block px-2 py-0.5 text-xs font-medium rounded-full ${statusBadge(skill.status)}`}>
            {STATUS_CN[skill.status] || skill.status}
          </span>
        </td>
        <td className="px-4 py-3 text-center text-[var(--text-2)] text-xs">
          {skill.category}
        </td>
      </tr>
    </>
  );
}

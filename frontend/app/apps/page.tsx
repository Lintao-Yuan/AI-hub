"use client";

/**
 * 应用导航列表页 — 用新架构(ResourceListPage + 声明式 spec)。
 *
 * 与 skills/mcp/plugins 不同的是:
 *  - 没有 source 维度 (apps 都是内部应用)
 *  - 列表用卡片栅格而不是行,通过 wrapItems prop 覆盖
 *  - 单卡片有复制 URL / 在新窗口打开两个快捷操作
 */

import { useState } from "react";
import Link from "next/link";

import type { InternalApp } from "@/lib/types";
import { ResourceListPage } from "@/components/list/ResourceListPage";
import { CategoryBadge } from "@/components/ui/CategoryBadge";
import { RESOURCE_CATEGORIES } from "@/lib/categories";
import type { FilterDimension } from "@/lib/useResourceQuery";
import { API_BASE } from "@/lib/api";

const DATA_FILTERS: FilterDimension[] = [
  { name: "q", kind: "search", placeholder: "搜索应用名字 / 描述..." },
  {
    name: "category",
    kind: "chips",
    options: [
      { value: "", label: "全部" },
      ...RESOURCE_CATEGORIES.map((c) => ({ value: c, label: c })),
    ],
  },
];

const fullIconUrl = (u: string | null): string | null => {
  if (!u) return null;
  return u.startsWith("http") ? u : `${API_BASE}${u}`;
};

function AppCard({ app }: { app: InternalApp }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(app.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };

  const handleOpen = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    window.open(app.url, "_blank", "noopener,noreferrer");
  };

  return (
    <div className="group relative rounded-2xl border border-[var(--border)] bg-[var(--bg-surface)] p-5 hover:shadow-[0_8px_24px_rgba(99,102,241,0.08)] hover:-translate-y-0.5 hover:border-[var(--accent)] transition-all h-full flex flex-col">
      <div className="absolute top-3 right-3 flex items-center gap-1 z-10">
        <button
          onClick={handleCopy}
          title="复制链接"
          className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-3)] hover:text-[var(--accent)] hover:bg-[var(--bg-muted)] transition-colors"
        >
          {copied ? (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 6L9 17L4 12" />
            </svg>
          ) : (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <rect x="9" y="9" width="13" height="13" rx="2" />
              <path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" />
            </svg>
          )}
        </button>
        <button
          onClick={handleOpen}
          title={`打开 ${app.url}`}
          className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-3)] hover:text-[var(--accent)] hover:bg-[var(--bg-muted)] transition-colors"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6" />
            <polyline points="15 3 21 3 21 9" />
            <line x1="10" y1="14" x2="21" y2="3" />
          </svg>
        </button>
      </div>

      <Link href={`/apps/${app.name}`} title={app.url} className="block flex-1 flex flex-col">
        <div className="flex items-start gap-3 mb-3">
          <div className="w-12 h-12 rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300 flex items-center justify-center text-2xl flex-shrink-0 overflow-hidden font-bold">
            {app.icon_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={fullIconUrl(app.icon_url)!} alt="" className="w-full h-full object-cover" />
            ) : (
              app.icon_emoji || app.display_name.charAt(0).toUpperCase()
            )}
          </div>
          <div className="min-w-0 flex-1 pr-16">
            <h3
              className="text-[15px] font-semibold text-[var(--text-0)] group-hover:text-[var(--accent)] transition-colors leading-tight truncate"
              title={app.description_zh || app.description || ""}
            >
              {app.display_name}
            </h3>
            {app.owner_name && (
              <p className="text-[12px] text-[var(--text-3)] mt-0.5 truncate">
                by @{app.owner_name}
              </p>
            )}
          </div>
        </div>
        <p className="text-[13.5px] text-[var(--text-2)] leading-relaxed line-clamp-2 min-h-[2.6em] mb-4 flex-1">
          {app.description || "暂无描述"}
        </p>
      </Link>

      <div className="pt-3 border-t border-[var(--divider)] flex items-center justify-between gap-2">
        {app.category && <CategoryBadge value={app.category} size="sm" />}
        {app.owner_team && (
          <span className="text-[12px] text-[var(--text-3)] truncate">{app.owner_team}</span>
        )}
      </div>
    </div>
  );
}

export default function AppsPage() {
  return (
    <ResourceListPage<InternalApp>
      title="应用"
      filters={DATA_FILTERS}
      endpoint="/api/apps"
      renderItem={(app) => <AppCard app={app} />}
      itemKey={(app) => app.id}
      wrapItems={(children) => (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {children}
        </div>
      )}
      emptyText="没有找到匹配的应用"
    />
  );
}

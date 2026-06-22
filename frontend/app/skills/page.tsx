"use client";

/**
 * Skills 列表页 — aitmpl 网格风。
 */

import { Suspense } from "react";

import type { Skill } from "@/lib/types";
import { ResourceListPage } from "@/components/list/ResourceListPage";
import { ResourceCard } from "@/components/list/ResourceCard";
import { Skeleton } from "@/components/ui/Skeleton";
import { CategoryBadge } from "@/components/ui/CategoryBadge";
import { RESOURCE_CATEGORIES, normaliseCategory } from "@/lib/categories";
import type { FilterDimension } from "@/lib/useResourceQuery";

/* ── filter spec (声明式) ───────────────────────────────────── */

const DATA_FILTERS: FilterDimension[] = [
  {
    name: "q",
    kind: "search",
    placeholder: "搜索 Skill 名字 / 描述...",
  },
  {
    name: "category",
    kind: "chips",
    options: [
      { value: "", label: "全部" },
      ...RESOURCE_CATEGORIES.map((c) => ({ value: c, label: c })),
    ],
  },
  {
    name: "sort",
    kind: "select",
    label: "排序",
    defaultValue: "总榜",
    clientSide: true,
    options: [
      { value: "总榜", label: "总榜" },
      { value: "周趋势", label: "周趋势" },
      { value: "新上架", label: "新上架" },
    ],
  },
];

/* ── client-side sort comparators ──────────────────────────── */

const CLIENT_SORT = {
  新上架: (a: Skill, b: Skill) =>
    new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
  周趋势: (a: Skill, b: Skill) => {
    const now = Date.now();
    const score = (s: Skill) =>
      s.install_count * 2 +
      Math.max(
        0,
        7 -
          (now - new Date(s.updated_at || s.created_at).getTime()) /
            (24 * 3600 * 1000)
      ) * 5;
    return score(b) - score(a);
  },
  总榜: (a: Skill, b: Skill) => b.install_count - a.install_count,
};

/* ── 单卡片渲染器 ────────────────────────────────────────── */

function resolveCategory(s: Skill): string | null {
  return (
    normaliseCategory(s.category) ??
    normaliseCategory(
      (s.tags || []).find((t) =>
        (RESOURCE_CATEGORIES as readonly string[]).includes(t)
      ) ?? null
    )
  );
}

const SKILL_ACCENT = "#8B5CF6";

function SkillCard({ skill: s }: { skill: Skill }) {
  const cat = resolveCategory(s);
  return (
    <ResourceCard
      href={`/skills/${s.name}`}
      letter={(s.display_name || s.name).charAt(0)}
      title={s.display_name || s.name}
      subtitle={s.name}
      authorName={s.author_name}
      description={s.description_zh || s.description}
      accentHex={SKILL_ACCENT}
      badge={
        s.source === "third_party" ? (
          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
            第三方
          </span>
        ) : null
      }
      chips={cat && <CategoryBadge value={cat} />}
      stat={`${s.install_count.toLocaleString()} 次安装`}
    />
  );
}

/* ── 页面 ────────────────────────────────────────────────────── */

export default function SkillsPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-6xl mx-auto px-6 md:px-10 py-10">
          <Skeleton className="h-9 w-40 mb-3" />
          <Skeleton className="h-4 w-64 mb-8" />
          <Skeleton className="h-10 w-full mb-3" />
        </div>
      }
    >
      <ResourceListPage<Skill>
        title="Skills"
        layout="grid"
        filters={DATA_FILTERS}
        endpoint="/api/skills"
        searchEndpoint="/api/skills/search"
        renderItem={(s) => <SkillCard skill={s} />}
        clientSort={CLIENT_SORT}
        itemKey={(s) => s.id}
        emptyText="没有找到匹配的 Skill"
      />
    </Suspense>
  );
}

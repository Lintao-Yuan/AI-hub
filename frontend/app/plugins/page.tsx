"use client";

/**
 * Plugins 列表页 — aitmpl 网格风。
 */

import type { Plugin } from "@/lib/types";
import { ResourceListPage } from "@/components/list/ResourceListPage";
import { ResourceCard } from "@/components/list/ResourceCard";
import { CategoryBadge } from "@/components/ui/CategoryBadge";
import { RESOURCE_CATEGORIES } from "@/lib/categories";
import type { FilterDimension } from "@/lib/useResourceQuery";

const DATA_FILTERS: FilterDimension[] = [
  { name: "q", kind: "search", placeholder: "搜索 Plugin 名字 / 描述..." },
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

const CLIENT_SORT = {
  新上架: (a: Plugin, b: Plugin) =>
    new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
  周趋势: (a: Plugin, b: Plugin) => {
    const now = Date.now();
    const score = (p: Plugin) =>
      p.install_count * 2 +
      Math.max(
        0,
        7 - (now - new Date(p.updated_at).getTime()) / (24 * 3600 * 1000)
      ) * 5;
    return score(b) - score(a);
  },
  总榜: (a: Plugin, b: Plugin) => b.install_count - a.install_count,
};

const PLUGIN_ACCENT = "#22C55E";

function PluginCard({ plugin: p }: { plugin: Plugin }) {
  return (
    <ResourceCard
      href={`/plugins/${p.name}`}
      letter={p.display_name.charAt(0)}
      title={p.display_name}
      subtitle={p.name}
      authorName={p.author_name}
      description={p.description}
      accentHex={PLUGIN_ACCENT}
      badge={
        p.source === "third_party" ? (
          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
            第三方
          </span>
        ) : null
      }
      chips={<CategoryBadge value={p.spec.category} />}
      stat={`${p.install_count.toLocaleString()} 次部署`}
    />
  );
}

export default function PluginListPage() {
  return (
    <ResourceListPage<Plugin>
      title="Plugins"
      layout="grid"
      filters={DATA_FILTERS}
      endpoint="/api/plugin"
      searchEndpoint="/api/plugin/search"
      renderItem={(p) => <PluginCard plugin={p} />}
      clientSort={CLIENT_SORT}
      itemKey={(p) => p.id}
      emptyText="没有找到匹配的 Plugin"
    />
  );
}

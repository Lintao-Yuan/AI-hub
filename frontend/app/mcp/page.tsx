"use client";

/**
 * MCP 列表页 — aitmpl 网格风。
 */

import type { Mcp } from "@/lib/types";
import { ResourceListPage } from "@/components/list/ResourceListPage";
import { ResourceCard } from "@/components/list/ResourceCard";
import { CategoryBadge } from "@/components/ui/CategoryBadge";
import { RESOURCE_CATEGORIES } from "@/lib/categories";
import type { FilterDimension } from "@/lib/useResourceQuery";

const DATA_FILTERS: FilterDimension[] = [
  { name: "q", kind: "search", placeholder: "搜索 MCP 名字 / 描述..." },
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
  新上架: (a: Mcp, b: Mcp) =>
    new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
  周趋势: (a: Mcp, b: Mcp) => {
    const now = Date.now();
    const score = (m: Mcp) =>
      m.install_count * 2 +
      Math.max(
        0,
        7 - (now - new Date(m.updated_at).getTime()) / (24 * 3600 * 1000)
      ) * 5;
    return score(b) - score(a);
  },
  总榜: (a: Mcp, b: Mcp) => b.install_count - a.install_count,
};

const MCP_ACCENT = "#F59E0B";

function McpCard({ mcp: m }: { mcp: Mcp }) {
  return (
    <ResourceCard
      href={`/mcp/${m.name}`}
      letter={m.display_name.charAt(0)}
      title={m.display_name}
      subtitle={m.name}
      authorName={m.author_name}
      description={m.description}
      accentHex={MCP_ACCENT}
      badge={
        m.source === "third_party" ? (
          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
            第三方
          </span>
        ) : null
      }
      chips={<CategoryBadge value={m.spec.category} />}
      stat={`${m.install_count.toLocaleString()} 次部署`}
    />
  );
}

export default function McpListPage() {
  return (
    <ResourceListPage<Mcp>
      title="MCP Servers"
      layout="grid"
      filters={DATA_FILTERS}
      endpoint="/api/mcp"
      searchEndpoint="/api/mcp/search"
      renderItem={(m) => <McpCard mcp={m} />}
      clientSort={CLIENT_SORT}
      itemKey={(m) => m.id}
      emptyText="没有找到匹配的 MCP"
    />
  );
}

/**
 * ResourceListPage — 列表页统一 shell。
 *
 * 接受声明式的 spec(标题 + 数据 filter + endpoint + 单行渲染器),
 * 内部组装 useResourceQuery + FilterBar + 标准 header + skeleton + empty state。
 *
 * 4 个列表页(skills/mcp/plugins/apps)用同一个 shell,差异只在 spec 字段。
 * 「可见范围」是全局 scope,由 Navbar 上的 ScopeBar 控制,不在此处。
 */

"use client";

import { ReactNode, Suspense } from "react";

import { FilterBar } from "./FilterBar";
import { Skeleton } from "@/components/ui/Skeleton";
import { Pagination } from "@/components/ui/Pagination";
import {
  useResourceQuery,
  type FilterDimension,
  type UseResourceQueryConfig,
} from "@/lib/useResourceQuery";

export interface ResourceListPageProps<T> {
  /** 页面标题 */
  title: string;
  /** 副标题 */
  subtitle?: string;
  /** 数据级 filter — 显示在 FilterBar */
  filters: FilterDimension[];
  /** 右上角操作按钮(发布等) */
  headerActions?: ReactNode;
  /** API endpoint 与 search endpoint */
  endpoint: string;
  searchEndpoint?: string;
  /** 单行渲染器 */
  renderItem: (item: T, index: number) => ReactNode;
  /** 客户端排序函数。可选,key 与 filters 里 kind='sort' 维度的 option.value 对应 */
  clientSort?: Record<string, (a: T, b: T) => number>;
  /** 默认排序键(没匹配上 clientSort 时用这个) */
  defaultSortKey?: string;
  /** 数据维度的 ID 字段名,做 React key 用 */
  itemKey: (item: T) => string | number;
  /** 列表样式自定义,默认是一个有边框的卡片 */
  wrapItems?: (children: ReactNode) => ReactNode;
  /** 分页大小 */
  pageSize?: number;
  /** 自定义空状态文案 */
  emptyText?: string;
  /** 布局模式:row(默认,沿用旧表格) | grid(aitmpl 卡片网格,3 列 lg / 2 列 md / 1 列 sm) */
  layout?: "row" | "grid";
}

export function ResourceListPage<T>(props: ResourceListPageProps<T>) {
  // useSearchParams 需要 Suspense 边界 (Next 14 静态构建要求)
  return (
    <Suspense
      fallback={
        <main className="max-w-6xl mx-auto px-6 md:px-10 py-8">
          <Skeleton className="h-8 w-32 mb-2" />
          <Skeleton className="h-4 w-64 mb-6" />
          <Skeleton className="h-10 w-full mb-3" />
        </main>
      }
    >
      <ResourceListPageInner {...props} />
    </Suspense>
  );
}

function ResourceListPageInner<T>({
  title,
  subtitle,
  filters,
  headerActions,
  endpoint,
  searchEndpoint,
  renderItem,
  clientSort,
  itemKey,
  wrapItems,
  pageSize = 12,
  emptyText = "没有找到匹配的内容",
  layout = "row",
}: ResourceListPageProps<T>) {
  const config: UseResourceQueryConfig<T> = {
    endpoint,
    searchEndpoint,
    filters,
    pageSize,
  };

  const { items, total, loading, values, setValue, page, totalPages, setPage } =
    useResourceQuery<T>(config);

  // 客户端 sort: 第一个标了 clientSide 且配了 clientSort 的维度生效
  const sortDim = filters.find((f) => f.clientSide && clientSort);
  const sortKey = sortDim ? values[sortDim.name] ?? sortDim.defaultValue ?? "" : "";
  const sorted = (() => {
    if (!sortDim || !clientSort || !clientSort[sortKey]) return items;
    return [...items].sort(clientSort[sortKey]);
  })();

  return (
    <main className="max-w-6xl mx-auto px-6 md:px-10 py-10">
      {/* Header: 标题 + 副标题 + 主操作 */}
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[40px] md:text-[52px] leading-[1.05] font-bold text-[var(--text-0)] tracking-tight mb-2">{title}</h1>
          {subtitle && (
            <p className="text-[15px] text-[var(--text-2)]">{subtitle}</p>
          )}
        </div>
        {headerActions && (
          <div className="flex items-center gap-3">{headerActions}</div>
        )}
      </header>

      {/* FilterBar: 数据级筛选 (共 N 个 放在 endSlot) */}
      <div className="mb-6">
        <FilterBar
          dimensions={filters}
          values={values}
          onChange={setValue}
          endSlot={
            <span className="text-sm text-[var(--text-2)] whitespace-nowrap">
              共 {total} 个
            </span>
          }
        />
      </div>

      {loading ? (
        layout === "grid" ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="rounded-2xl border border-[var(--border)] bg-[var(--bg-surface)] p-5 space-y-3">
                <div className="flex items-start gap-3">
                  <Skeleton className="w-12 h-12 rounded-xl" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-4 w-3/4" />
                    <Skeleton className="h-3 w-1/3" />
                  </div>
                </div>
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-4/5" />
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-2 py-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="flex items-center gap-4 px-4 py-4">
                <Skeleton className="w-11 h-11 rounded-xl" />
                <div className="flex-1 space-y-1.5">
                  <Skeleton className="h-4 w-1/4" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
                <Skeleton className="w-16 h-4 rounded" />
              </div>
            ))}
          </div>
        )
      ) : sorted.length === 0 ? (
        <div className="text-[var(--text-3)] py-16 text-center">{emptyText}</div>
      ) : wrapItems ? (
        wrapItems(
          <>
            {sorted.map((item, i) => (
              <div key={itemKey(item)}>{renderItem(item, i)}</div>
            ))}
          </>
        )
      ) : layout === "grid" ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {sorted.map((item, i) => (
            <div key={itemKey(item)}>{renderItem(item, i)}</div>
          ))}
        </div>
      ) : (
        <div className="border border-[var(--border)] rounded-2xl overflow-hidden bg-[var(--bg-surface)]">
          {sorted.map((item, i) => (
            <div key={itemKey(item)}>{renderItem(item, i)}</div>
          ))}
        </div>
      )}

      {!loading && sorted.length > 0 && (
        <Pagination page={page} totalPages={totalPages} onChange={setPage} />
      )}
    </main>
  );
}

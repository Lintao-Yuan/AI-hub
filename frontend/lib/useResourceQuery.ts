/**
 * useResourceQuery — 列表页统一的"取数 + 筛选状态 + URL 同步"hook。
 *
 * 把 4 个列表页(skill/mcp/plugin/app)重复的 state/useEffect/load 函数收敛成一处。
 * 每个筛选维度都是一等公民(FilterDimension),通过 spec 声明,而不是临时变量。
 *
 * 设计要点:
 * - 所有 filter 值都同步到 URL searchParams,刷新/分享/后退保留状态
 * - 可选的 localStorage 持久化(用户级偏好,如"我的部门视图")
 * - search/list endpoint 切换由 q 是否有值自动决定
 * - sort 是"客户端 sort",不送后端但仍占 URL 位
 */

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import { api } from "@/lib/api";
import { useScope } from "@/lib/scopeContext";

export type FilterValue = string | number | null | undefined;

export type FilterKind = "search" | "toggle" | "chips" | "select" | "sort";

export interface FilterOption {
  value: string;
  label: string;
}

/** 一个筛选维度的声明。所有列表页都通过组合这些 dimension 配置自己的筛选条。 */
export interface FilterDimension {
  /** URL 参数名 + state key */
  name: string;
  kind: FilterKind;
  /** 显示用 label(放在控件前) */
  label?: string;
  /** 默认值 */
  defaultValue?: string;
  /** 选项(toggle/chips/select/sort 用) */
  options?: FilterOption[];
  /** search 用 placeholder */
  placeholder?: string;
  /** 是否同步到 localStorage(用户偏好持久化) */
  persistLocal?: boolean;
  /** 客户端 sort 模式专属:不送后端 */
  clientSide?: boolean;
}

export interface UseResourceQueryConfig<T> {
  /** 主列表 endpoint */
  endpoint: string;
  /** 有 search q 时切换到这个 endpoint(可选) */
  searchEndpoint?: string;
  /** 筛选维度声明 */
  filters: FilterDimension[];
  /** 分页大小,默认 100 */
  pageSize?: number;
}

interface ListResponse<T> {
  items: T[];
  total: number;
  page?: number;
  page_size?: number;
}

// LS 键带版本号:升级默认值/语义后 bump 一次,旧用户的 LS 自然失效,
// 全部回到声明的 defaultValue。重命名时同步更新即可。
const LS_PREFIX = "skillshub.filter.v2.";

function readLocal(name: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(LS_PREFIX + name);
  } catch {
    return null;
  }
}

function writeLocal(name: string, value: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (value == null || value === "") {
      window.localStorage.removeItem(LS_PREFIX + name);
    } else {
      window.localStorage.setItem(LS_PREFIX + name, value);
    }
  } catch {
    // 隐私模式 / 满 — 不致命
  }
}

export interface UseResourceQueryResult<T> {
  items: T[];
  total: number;
  loading: boolean;
  values: Record<string, string>;
  setValue: (name: string, value: string) => void;
  reload: () => void;
  /** 当前页(1-based) */
  page: number;
  /** 单页数量 */
  pageSize: number;
  /** 总页数 = ceil(total / pageSize),至少 1 */
  totalPages: number;
  /** 跳转到指定页 */
  setPage: (p: number) => void;
}

export function useResourceQuery<T>(
  config: UseResourceQueryConfig<T>
): UseResourceQueryResult<T> {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { query: scopeQuery } = useScope();

  const pageSize = config.pageSize ?? 12;

  // 初始化每个 dimension 的当前值:URL > localStorage > defaultValue
  const computeInitialValues = useCallback((): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const f of config.filters) {
      const urlVal = searchParams.get(f.name);
      if (urlVal !== null) {
        out[f.name] = urlVal;
        continue;
      }
      if (f.persistLocal) {
        const lsVal = readLocal(f.name);
        if (lsVal !== null) {
          out[f.name] = lsVal;
          continue;
        }
      }
      out[f.name] = f.defaultValue ?? "";
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [values, setValues] = useState<Record<string, string>>(computeInitialValues);
  const [items, setItems] = useState<T[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [page, setPageState] = useState<number>(() => {
    const raw = searchParams.get("page");
    const n = raw ? parseInt(raw, 10) : 1;
    return Number.isFinite(n) && n > 0 ? n : 1;
  });
  const reqIdRef = useRef(0);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  // setValue: 更新内存 + URL + (可选) localStorage;改 filter 时重置到第 1 页
  const setValue = useCallback(
    (name: string, value: string) => {
      const dim = config.filters.find((f) => f.name === name);
      setValues((prev) => ({ ...prev, [name]: value }));
      if (dim?.persistLocal) writeLocal(name, value || null);
      // 同步 URL,filter 变更同时重置 page 到 1
      const next = new URLSearchParams(searchParams.toString());
      if (value === "" || value == null) {
        next.delete(name);
      } else {
        next.set(name, value);
      }
      // client-side sort 只是排序,不重置页码
      if (!dim?.clientSide) {
        next.delete("page");
        setPageState(1);
      }
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [config.filters, pathname, router, searchParams]
  );

  // setPage: 跳转到指定页(夹紧到 [1, totalPages]),同步 URL
  const setPage = useCallback(
    (p: number) => {
      const clamped = Math.max(1, Math.min(totalPages, Math.floor(p) || 1));
      setPageState(clamped);
      const next = new URLSearchParams(searchParams.toString());
      if (clamped > 1) next.set("page", String(clamped));
      else next.delete("page");
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
      // 翻页后回到顶部,体验更顺
      if (typeof window !== "undefined") {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    },
    [pathname, router, searchParams, totalPages]
  );

  // 真正发请求
  const fetchOnce = useCallback(async () => {
    const myReqId = ++reqIdRef.current;
    setLoading(true);
    try {
      const params = new URLSearchParams();
      let q = "";
      for (const f of config.filters) {
        if (f.clientSide) continue;        // sort 等不送后端
        const v = values[f.name];
        if (v == null || v === "") continue;
        if (f.kind === "search") {
          q = v;
        }
        params.set(f.name, v);
      }
      // 注入全局 scope (view + source + dept_id) — 列表页 dimension 里若声明了同名 filter
      // 也会被这里的 scope 覆盖,因为 scope 是页面级共享筛选,优先级更高
      params.set("view", scopeQuery.view);
      if (scopeQuery.source) params.set("source", scopeQuery.source);
      else params.delete("source");
      if (scopeQuery.deptId != null) params.set("dept_id", String(scopeQuery.deptId));
      else params.delete("dept_id");
      params.set("page", String(page));
      params.set("page_size", String(pageSize));

      const endpoint =
        q && config.searchEndpoint
          ? `${config.searchEndpoint}?${params.toString()}`
          : `${config.endpoint}?${params.toString()}`;

      const data = await api.get<ListResponse<T>>(endpoint);
      if (myReqId !== reqIdRef.current) return; // 过期请求丢弃
      setItems(data.items || []);
      setTotal(data.total || 0);
    } catch {
      if (myReqId !== reqIdRef.current) return;
      setItems([]);
      setTotal(0);
    } finally {
      if (myReqId === reqIdRef.current) setLoading(false);
    }
  }, [config.endpoint, config.searchEndpoint, config.filters, pageSize, page, values, scopeQuery]);

  // values / page 变化(除 clientSide 维度)自动 fetch
  const fetchDeps = useMemo(() => {
    return (
      config.filters
        .filter((f) => !f.clientSide)
        .map((f) => values[f.name] ?? "")
        .join("|") +
      "|scope=" +
      scopeQuery.view +
      ":" +
      scopeQuery.source +
      ":" +
      (scopeQuery.deptId ?? "") +
      "|page=" +
      page
    );
  }, [config.filters, values, scopeQuery, page]);

  useEffect(() => {
    void fetchOnce();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchDeps]);

  // total 缩水时如果当前 page 超出,夹回最后一页
  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [totalPages]);

  return {
    items,
    total,
    loading,
    values,
    setValue,
    reload: fetchOnce,
    page,
    pageSize,
    totalPages,
    setPage,
  };
}

/**
 * ScopeContext — 全局「可见范围」筛选器。
 *
 * 4 个互斥选项,UI 上是平铺 segmented chip。每个选项映射成一对后端 query:
 *   mine        view=mine, source=internal       — 部门可见的内部资源
 *   internal    view=all,  source=internal       — 所有公司内部
 *   third_party view=all,  source=third_party    — 仅第三方
 *   all         view=all,  source=               — 全部
 *
 * 当 scope=mine 时,额外有 deptId 状态:null = 用户自己部门(后端用 resolve_user_dept_ids),
 * 否则覆盖到指定一级部门。
 *
 * 切换 tab (Skills/MCP/Plugins/应用) 时 scope/deptId 保持不变;切换后当前列表立即重拉。
 */

"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { useAuth } from "./auth";

export type Scope = "mine" | "internal" | "third_party" | "all";

export const DEFAULT_SCOPE: Scope = "mine";

// 默认值/语义升级时 bump 一次,旧用户的 LS 自然失效回到 DEFAULT_SCOPE
const LS_KEY = "skillshub.scope.v3";
const LS_DEPT_KEY = "skillshub.scope.deptId.v1";

export interface ScopeQueryParams {
  view: "mine" | "all";
  source: "" | "internal" | "third_party";
  /** 仅 scope=mine 时有意义。null = 不传 dept_id (后端按用户自己部门) */
  deptId: number | null;
}

export function scopeToQuery(s: Scope, deptId: number | null): ScopeQueryParams {
  switch (s) {
    case "mine":
      return { view: "mine", source: "internal", deptId };
    case "internal":
      return { view: "all", source: "internal", deptId: null };
    case "third_party":
      return { view: "all", source: "third_party", deptId: null };
    case "all":
      return { view: "all", source: "", deptId: null };
  }
}

interface ScopeContextValue {
  scope: Scope;
  setScope: (s: Scope) => void;
  deptId: number | null;
  setDeptId: (id: number | null) => void;
  query: ScopeQueryParams;
}

const ScopeContext = createContext<ScopeContextValue | null>(null);

export function ScopeProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [scope, setScopeState] = useState<Scope>(DEFAULT_SCOPE);
  const [deptId, setDeptIdState] = useState<number | null>(null);

  // 首次挂载时读 LS (避免 SSR/CSR mismatch)
  useEffect(() => {
    try {
      const v = window.localStorage.getItem(LS_KEY) as Scope | null;
      if (v === "mine" || v === "internal" || v === "third_party" || v === "all") {
        setScopeState(v);
      }
      const d = window.localStorage.getItem(LS_DEPT_KEY);
      if (d != null) {
        const n = parseInt(d, 10);
        if (Number.isFinite(n) && n > 0) setDeptIdState(n);
      }
    } catch {
      // 隐私模式 / 不可用 — 用默认
    }
  }, []);

  const setScope = (s: Scope) => {
    setScopeState(s);
    try {
      window.localStorage.setItem(LS_KEY, s);
    } catch {
      // ignore
    }
  };

  const setDeptId = (id: number | null) => {
    setDeptIdState(id);
    try {
      if (id == null) window.localStorage.removeItem(LS_DEPT_KEY);
      else window.localStorage.setItem(LS_DEPT_KEY, String(id));
    } catch {
      // ignore
    }
  };

  return (
    <ScopeContext.Provider
      value={{
        scope,
        setScope,
        deptId,
        setDeptId,
        // 匿名用户没有部门归属,scope=mine 会返回空。降级为 all,确保浏览体验不被截断
        query: scopeToQuery(!user && scope === "mine" ? "all" : scope, deptId),
      }}
    >
      {children}
    </ScopeContext.Provider>
  );
}

export function useScope(): ScopeContextValue {
  const ctx = useContext(ScopeContext);
  if (!ctx) {
    throw new Error("useScope must be called inside <ScopeProvider>");
  }
  return ctx;
}

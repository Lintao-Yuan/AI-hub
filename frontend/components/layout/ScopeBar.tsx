/**
 * ScopeBar — 全局「可见范围」筛选器。Navbar 中间层的 segmented chip。
 *
 * 「仅我部门」chip 被拆成 2 段:左侧 chip 本体(切到 mine scope) + 右侧 ▾ 触发下拉,
 * 下拉显示三级部门树,默认展开用户所在 L1 链路;支持选 L1/L2/L3 任意层级。
 * 选中某部门 → 仍是 mine scope,但 deptId 切换到该部门(严格匹配:仅该部门祖先链可见)。
 */

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useScope, type Scope } from "@/lib/scopeContext";
import { DeptCascader } from "@/components/ui/DeptCascader";
import type { DepartmentNode } from "@/lib/types";

const ALL_OPTIONS: { value: Scope; label: string }[] = [
  { value: "mine", label: "部门" },
  { value: "third_party", label: "第三方" },
  { value: "all", label: "全部" },
];

export function ScopeBar() {
  const { scope, setScope, deptId, setDeptId } = useScope();
  const { user } = useAuth();
  // 匿名用户没有部门归属,隐藏「部门」chip,只保留 全部门/第三方/全部
  const options = user ? ALL_OPTIONS : ALL_OPTIONS.filter((o) => o.value !== "mine");
  const effectiveScope: Scope = !user && scope === "mine" ? "all" : scope;

  const [open, setOpen] = useState(false);
  const [depts, setDepts] = useState<DepartmentNode[]>([]);
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!user || depts.length > 0) return;
    api
      .get<DepartmentNode[]>("/api/departments")
      .then((d) => setDepts(d || []))
      .catch(() => {});
  }, [user, depts.length]);

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  // 当前选中的部门:scope=mine 时,deptId 显式值 > 用户自己最深层 dept
  const myDeptId = user?.department_id ?? user?.level1_dept_id ?? null;
  const myDeptName = user?.department_name ?? user?.level1_dept_name ?? null;
  const effectiveDeptId = scope === "mine" ? (deptId ?? null) : null;
  const deptGroupActive = effectiveScope === "mine" || effectiveScope === "internal";

  const effectiveDeptName = useMemo(() => {
    if (scope === "internal") return "全公司";
    if (scope !== "mine") return null;
    if (effectiveDeptId == null) return myDeptName;
    const d = depts.find((x) => x.id === effectiveDeptId);
    return d?.name ?? null;
  }, [scope, effectiveDeptId, depts, myDeptName]);

  return (
    <div className="flex items-center justify-center">
      <div
        ref={wrapperRef}
        className="inline-flex items-center rounded-full bg-[var(--bg-surface)] p-1 relative shadow-[0_1px_2px_rgba(0,0,0,0.04),0_6px_20px_-6px_rgba(0,0,0,0.08),0_0_0_1px_rgba(0,0,0,0.04)]"
        role="tablist"
        aria-label="可见范围"
      >
        {options.map((opt) => {
          const active = opt.value === "mine" ? deptGroupActive : effectiveScope === opt.value;
          if (opt.value === "mine") {
            const showName = active && effectiveDeptName;
            return (
              <div
                key="mine"
                className={`inline-flex items-center rounded-full transition-colors relative ${
                  active
                    ? "bg-[#0F0F0F] shadow-[0_1px_2px_rgba(0,0,0,0.1),0_8px_24px_-8px_rgba(0,0,0,0.25)]"
                    : "hover:bg-[var(--bg-muted)]"
                }`}
                onMouseEnter={() => setOpen(true)}
                onMouseLeave={() => setOpen(false)}
              >
                <button
                  onClick={() => setScope("mine")}
                  className={`pl-3.5 pr-1 py-1.5 text-[12.5px] transition-colors whitespace-nowrap rounded-l-full ${
                    active
                      ? "text-[#FAF6F0] font-semibold"
                      : "font-medium text-[var(--text-2)] hover:text-[var(--text-1)]"
                  }`}
                  title={showName ? `当前: ${effectiveDeptName}` : undefined}
                >
                  {showName ? `${effectiveDeptName}` : opt.label}
                </button>
                <button
                  onClick={() => setOpen((v) => !v)}
                  className={`pl-0.5 pr-2.5 py-1.5 text-[18px] leading-none transition-colors rounded-r-full ${
                    active
                      ? "text-[#FAF6F0]/70 hover:text-[#FAF6F0]"
                      : "text-[var(--text-3)] hover:text-[var(--text-1)]"
                  }`}
                  aria-label="选择部门"
                >
                  ▾
                </button>

                {open && (
                  <div className="absolute top-full left-0 z-50 pt-1">
                    <DeptCascader
                      depts={depts}
                      value={effectiveDeptId ?? myDeptId}
                      showAllOption
                      allOptionActive={scope === "internal"}
                      onSelectAllOption={() => {
                        setScope("internal");
                        setDeptId(null);
                        setOpen(false);
                      }}
                      onChange={(id) => {
                        setScope("mine");
                        setDeptId(id);
                        setOpen(false);
                      }}
                    />
                  </div>
                )}
              </div>
            );
          }
          return (
            <button
              key={opt.value}
              onClick={() => setScope(opt.value)}
              className={`px-3.5 py-1.5 text-[12.5px] rounded-full transition-colors whitespace-nowrap ${
                active
                  ? "bg-[#0F0F0F] text-[#FAF6F0] font-semibold shadow-[0_1px_2px_rgba(0,0,0,0.1),0_8px_24px_-8px_rgba(0,0,0,0.25)]"
                  : "font-medium text-[var(--text-2)] hover:bg-[var(--bg-muted)] hover:text-[var(--text-1)]"
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

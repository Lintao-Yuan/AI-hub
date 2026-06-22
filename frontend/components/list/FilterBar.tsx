/**
 * FilterBar — 列表页统一的筛选条。
 *
 * 接受一个 `dimensions` spec 数组,每种 kind 走对应的子控件(toggle/chips/search/select/sort)。
 * 把视觉风格统一在这一个组件里,4 个列表页不再各自拼:一处改样式 = 所有页同步改。
 *
 * dimensions[].kind:
 *   search  — 输入框 + 防抖
 *   toggle  — pill 三段 (公司内部/第三方/全部 这种)
 *   chips   — 流式按钮 (分类筛选)
 *   select  — 下拉
 *   sort    — 类似 toggle 但客户端排序用,标 ↕ 图标
 */

"use client";

import { useEffect, useRef, useState } from "react";
import type { FilterDimension } from "@/lib/useResourceQuery";

export interface FilterBarProps {
  dimensions: FilterDimension[];
  values: Record<string, string>;
  onChange: (name: string, value: string) => void;
  /** 显示在右侧的额外内容,通常是来源切换之类的"主筛选" */
  endSlot?: React.ReactNode;
}

export function FilterBar({ dimensions, values, onChange, endSlot }: FilterBarProps) {
  const searchDims = dimensions.filter((d) => d.kind === "search");
  const chipsDims = dimensions.filter((d) => d.kind === "chips");
  const sortDims = dimensions.filter((d) => d.kind === "sort");
  const toggleDims = dimensions.filter((d) => d.kind === "toggle");
  const selectDims = dimensions.filter((d) => d.kind === "select");

  const hasRightControls = selectDims.length > 0 || !!endSlot;

  return (
    <div className="space-y-3">
      {/* 第一行: search 单独占一行 */}
      {searchDims.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          {searchDims.map((d) => (
            <SearchInput
              key={d.name}
              value={values[d.name] ?? ""}
              placeholder={d.placeholder}
              onChange={(v) => onChange(d.name, v)}
            />
          ))}
        </div>
      )}

      {/* 第二行: toggle 单独 */}
      {toggleDims.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          {toggleDims.map((d) => (
            <Segmented
              key={d.name}
              dim={d}
              value={values[d.name] ?? ""}
              onChange={(v) => onChange(d.name, v)}
            />
          ))}
        </div>
      )}

      {/* 第三行: chips(左) + selects + endSlot(右对齐) — 同一行 */}
      {(chipsDims.length > 0 || hasRightControls) && (
        <div className="flex flex-wrap items-center gap-3">
          {chipsDims.map((d) => (
            <Chips
              key={d.name}
              dim={d}
              value={values[d.name] ?? ""}
              onChange={(v) => onChange(d.name, v)}
            />
          ))}
          {hasRightControls && (
            <div className="ml-auto flex items-center gap-3">
              {selectDims.map((d) => (
                <Select
                  key={d.name}
                  dim={d}
                  value={values[d.name] ?? ""}
                  onChange={(v) => onChange(d.name, v)}
                />
              ))}
              {endSlot}
            </div>
          )}
        </div>
      )}

      {/* 第四行: 排序 tabs (客户端 sort,kind='sort' — 目前未使用,保留) */}
      {sortDims.length > 0 && (
        <div className="flex items-center gap-6 border-b border-[var(--border)]">
          {sortDims.map((d) =>
            (d.options ?? []).map((opt) => {
              const active = (values[d.name] ?? d.defaultValue) === opt.value;
              return (
                <button
                  key={`${d.name}.${opt.value}`}
                  onClick={() => onChange(d.name, opt.value)}
                  className={`pb-2.5 text-sm font-medium transition-colors relative ${
                    active
                      ? "text-[var(--accent)]"
                      : "text-[var(--text-3)] hover:text-[var(--text-1)]"
                  }`}
                >
                  {opt.label}
                  {active && (
                    <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-[var(--accent)] rounded-full" />
                  )}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

/* ── 子控件 ────────────────────────────────────────────────────────── */

function SearchInput({
  value,
  placeholder,
  onChange,
}: {
  value: string;
  placeholder?: string;
  onChange: (v: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [composing, setComposing] = useState(false);
  // 外部 value 变化时同步
  useEffect(() => {
    setDraft(value);
  }, [value]);

  // 250ms debounce 提交 — 中文输入法组词期间不触发;清空(draft==="")立即触发
  useEffect(() => {
    if (composing) return;
    if (draft === value) return;
    if (draft === "") {
      onChange("");
      return;
    }
    const t = setTimeout(() => onChange(draft), 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, composing]);

  return (
    <div className="flex flex-1 min-w-[260px] relative">
      <svg
        className="absolute left-5 top-1/2 -translate-y-1/2 w-5 h-5 text-[var(--text-3)] pointer-events-none"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        viewBox="0 0 24 24"
        aria-hidden="true"
      >
        <circle cx="11" cy="11" r="7" />
        <path d="m21 21-4.3-4.3" strokeLinecap="round" />
      </svg>
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onCompositionStart={() => setComposing(true)}
        onCompositionEnd={(e) => {
          setComposing(false);
          // composition 结束的值在 e.currentTarget.value,已经通过 onChange 同步到 draft
          setDraft(e.currentTarget.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !composing) onChange(draft);
        }}
        placeholder={placeholder || "搜索..."}
        className="flex-1 pl-12 pr-12 py-3.5 rounded-full bg-[var(--bg-surface)] text-[15px] placeholder:text-[var(--text-3)] shadow-[0_1px_2px_rgba(0,0,0,0.04),0_6px_20px_-6px_rgba(0,0,0,0.08),0_0_0_1px_rgba(0,0,0,0.04)] focus:outline-none focus:shadow-[0_1px_2px_rgba(0,0,0,0.04),0_6px_20px_-6px_rgba(0,0,0,0.08),0_0_0_2px_var(--accent)]"
      />
      {draft && (
        <button
          type="button"
          onClick={() => {
            setDraft("");
            onChange("");
          }}
          aria-label="清空"
          className="absolute right-4 top-1/2 -translate-y-1/2 w-6 h-6 flex items-center justify-center text-[var(--text-3)] hover:text-[var(--text-1)] text-base"
        >
          ✕
        </button>
      )}
    </div>
  );
}

function Segmented({
  dim,
  value,
  onChange,
}: {
  dim: FilterDimension;
  value: string;
  onChange: (v: string) => void;
}) {
  const options = dim.options ?? [];
  return (
    <div
      className="inline-flex items-center rounded-full bg-[var(--bg-surface)] p-1 shrink-0 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_6px_20px_-6px_rgba(0,0,0,0.08),0_0_0_1px_rgba(0,0,0,0.04)]"
      role="tablist"
      aria-label={dim.label}
    >
      {options.map((opt) => {
        const active = value === opt.value || (!value && opt.value === (dim.defaultValue ?? ""));
        return (
          <button
            key={opt.value || "__empty"}
            onClick={() => onChange(opt.value)}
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
  );
}

function Select({
  dim,
  value,
  onChange,
}: {
  dim: FilterDimension;
  value: string;
  onChange: (v: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);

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

  const options = dim.options ?? [];
  const currentValue = value || (dim.defaultValue ?? "");
  const current = options.find((o) => o.value === currentValue) ?? options[0];

  return (
    <div ref={wrapperRef} className="relative inline-flex items-center">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-surface)] pl-4 pr-3 py-1.5 text-[12.5px] font-medium text-[var(--text-1)] shadow-[0_1px_2px_rgba(0,0,0,0.04),0_6px_20px_-6px_rgba(0,0,0,0.08),0_0_0_1px_rgba(0,0,0,0.04)] hover:bg-[var(--bg-muted)] focus:outline-none transition-colors"
      >
        {current?.label}
        <svg
          className={`w-3.5 h-3.5 text-[var(--text-3)] transition-transform ${open ? "rotate-180" : ""}`}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && (
        <div className="absolute top-full right-0 mt-2 z-50 min-w-[150px] rounded-2xl bg-[var(--bg-surface)] py-1.5 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_24px_60px_-20px_rgba(31,38,135,0.18),0_0_0_1px_rgba(0,0,0,0.05)] overflow-hidden">
          {options.map((opt) => {
            const active = opt.value === current?.value;
            return (
              <button
                key={opt.value || "__empty"}
                type="button"
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`block w-full text-left px-3.5 py-2 text-[13px] transition-colors ${
                  active
                    ? "bg-[var(--bg-muted)] text-[var(--text-0)] font-semibold"
                    : "text-[var(--text-1)] hover:bg-[var(--bg-muted)]"
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  {active && (
                    <svg className="w-3.5 h-3.5 text-[var(--accent)]" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                      <path d="M4 12l5 5L20 6" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                  {!active && <span className="w-3.5" />}
                  {opt.label}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Chips({
  dim,
  value,
  onChange,
}: {
  dim: FilterDimension;
  value: string;
  onChange: (v: string) => void;
}) {
  const options = dim.options ?? [];
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={opt.value || "__all"}
            onClick={() => onChange(opt.value)}
            className={`px-4 py-1.5 rounded-full text-[12.5px] transition-all whitespace-nowrap ${
              active
                ? "bg-[#0F0F0F] text-[#FAF6F0] font-semibold shadow-[0_1px_2px_rgba(0,0,0,0.1),0_8px_24px_-8px_rgba(0,0,0,0.25)]"
                : "font-medium bg-[var(--bg-surface)] text-[var(--text-2)] shadow-[0_1px_2px_rgba(0,0,0,0.04),0_6px_20px_-6px_rgba(0,0,0,0.08),0_0_0_1px_rgba(0,0,0,0.04)] hover:text-[var(--text-1)]"
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

"use client";

/**
 * 资源来源筛选 — 公司内部 / 第三方 / 全部 三选一。
 *
 * 跟分类筛选并列(category 是"做什么",source 是"从哪儿来"),所以单独抽出来。
 * size="lg" 用在页面顶部的主筛选位,默认 size 用在嵌入式场景。
 */

export type SourceFilter = "" | "internal" | "third_party";

interface Props {
  value: SourceFilter;
  onChange: (v: SourceFilter) => void;
  size?: "default" | "lg";
}

const OPTIONS: { value: SourceFilter; label: string }[] = [
  { value: "internal", label: "公司内部" },
  { value: "third_party", label: "第三方" },
  { value: "", label: "全部" },
];

export function SourceToggle({ value, onChange, size = "default" }: Props) {
  const isLg = size === "lg";
  const containerCls = isLg
    ? "inline-flex rounded-full border border-[var(--border)] bg-[var(--bg-surface)] p-1 shrink-0 shadow-sm"
    : "inline-flex rounded-full border border-[var(--border)] bg-[var(--bg-surface)] p-0.5 shrink-0";
  const buttonBaseCls = isLg
    ? "px-6 py-2 text-sm font-semibold rounded-full transition-colors whitespace-nowrap"
    : "px-3 py-1 text-xs font-medium rounded-full transition-colors whitespace-nowrap";

  return (
    <div className={containerCls}>
      {OPTIONS.map((opt) => (
        <button
          key={opt.value || "all"}
          onClick={() => onChange(opt.value)}
          className={`${buttonBaseCls} ${
            value === opt.value
              ? "bg-[var(--accent)] text-white"
              : "text-[var(--text-2)] hover:text-[var(--text-1)]"
          }`}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

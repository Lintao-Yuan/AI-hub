/**
 * KpiCard — TailAdmin 风格 KPI 卡(精确还原 nextjs-demo.tailadmin.com)。
 *
 * 布局:
 *   ┌──────────────────┐
 *   │  [icon 48×48]    │   <- 灰底圆角方块
 *   │                  │
 *   │  Label           │   <- text-sm gray-500
 *   │  3,782       ▲11%│   <- 大数字 + delta chip(右下)
 *   └──────────────────┘
 */

import type { ReactNode } from "react";

interface KpiCardProps {
  label: string;
  value: ReactNode;
  delta?: number | null;
  deltaUnit?: string;
  icon?: ReactNode;
  hint?: ReactNode;
}

export function KpiCard({ label, value, delta, deltaUnit = "%", icon, hint }: KpiCardProps) {
  const hasDelta = typeof delta === "number";
  const positive = hasDelta && delta! >= 0;

  return (
    <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-surface)] p-5 md:p-6">
      {icon && (
        <div className="flex items-center justify-center w-12 h-12 bg-[var(--bg-muted)] rounded-xl text-[var(--text-1)]">
          {icon}
        </div>
      )}
      <div className="flex items-end justify-between mt-5">
        <div className="min-w-0">
          <span className="text-sm text-[var(--text-2)]">{label}</span>
          <h4 className="mt-2 text-[24px] font-bold text-[var(--text-0)] tabular-nums leading-none">
            {value}
          </h4>
          {hint && <div className="text-xs text-[var(--text-3)] mt-2">{hint}</div>}
        </div>
        {hasDelta && (
          <span
            className={`inline-flex items-center px-2.5 py-0.5 justify-center gap-1 rounded-full font-medium text-sm ${
              positive
                ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400"
                : "bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-400"
            }`}
          >
            <svg width="13" height="12" fill="none" className={positive ? "" : "rotate-180"}>
              <path
                fill="currentColor"
                fillRule="evenodd"
                d="M6.065 1.624a.75.75 0 0 1 .558-.25h.001c.192 0 .384.073.531.22l3 2.998a.75.75 0 1 1-1.06 1.06l-1.722-1.72v6.193a.75.75 0 0 1-1.5 0v-6.19L4.155 5.654a.75.75 0 0 1-1.06-1.061z"
                clipRule="evenodd"
              />
            </svg>
            {Math.abs(delta!).toFixed(2)}{deltaUnit}
          </span>
        )}
      </div>
    </div>
  );
}

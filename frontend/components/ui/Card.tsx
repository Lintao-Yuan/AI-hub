/**
 * Card — 统一卡片容器。
 *
 * 变体:
 *   default — 白底圆角,hover 微抬升 + indigo 边框
 *   ghost   — 透明无边框,仅做布局占位
 *   elevated — 默认带阴影(适合 admin KPI 卡)
 */

import { type HTMLAttributes, forwardRef } from "react";

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  variant?: "default" | "ghost" | "elevated";
  interactive?: boolean;
}

export const Card = forwardRef<HTMLDivElement, CardProps>(
  ({ variant = "default", interactive = false, className = "", children, ...props }, ref) => {
    const base = "rounded-2xl transition-all";
    const variants = {
      default:
        "bg-[var(--bg-surface)] border border-[var(--border)]",
      ghost: "bg-transparent",
      elevated:
        "bg-[var(--bg-surface)] border border-[var(--border)] shadow-[0_1px_3px_rgba(0,0,0,0.04)]",
    };
    const hover = interactive
      ? "hover:border-[var(--accent)] hover:shadow-[0_8px_24px_rgba(99,102,241,0.08)] hover:-translate-y-0.5 cursor-pointer"
      : "";
    return (
      <div
        ref={ref}
        className={`${base} ${variants[variant]} ${hover} ${className}`}
        {...props}
      >
        {children}
      </div>
    );
  }
);
Card.displayName = "Card";

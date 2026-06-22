/**
 * Hero — 列表页 / 详情页顶部大标题区。
 *
 * 视觉:大标题 + 副标题(可选) + 右侧 actions 槽。
 * 风格灵感:aitmpl.com/plugins 顶部「Plugins & Marketplaces」hero。
 */

import type { ReactNode } from "react";

interface HeroProps {
  title: string;
  subtitle?: ReactNode;
  /** 标题旁的小标(如 "30 collections") */
  badge?: ReactNode;
  /** 右上角操作 */
  actions?: ReactNode;
  /** 标题下方插槽(例如搜索框) */
  children?: ReactNode;
}

export function Hero({ title, subtitle, badge, actions, children }: HeroProps) {
  return (
    <header className="mb-8">
      <div className="flex flex-wrap items-start justify-between gap-4 mb-2">
        <div className="flex items-baseline gap-3">
          <h1 className="text-[34px] leading-tight font-bold text-[var(--text-0)] tracking-tight">
            {title}
          </h1>
          {badge && (
            <span className="text-[13px] text-[var(--text-3)] font-medium">
              {badge}
            </span>
          )}
        </div>
        {actions && <div className="flex items-center gap-3">{actions}</div>}
      </div>
      {subtitle && (
        <p className="text-[15px] text-[var(--text-2)] max-w-2xl">{subtitle}</p>
      )}
      {children && <div className="mt-6">{children}</div>}
    </header>
  );
}

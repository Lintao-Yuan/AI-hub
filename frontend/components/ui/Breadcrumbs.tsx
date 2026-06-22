"use client";

import Link from "next/link";

interface Crumb {
  label: string;
  href?: string;
}

/** 顶部面包屑 — 与 /apps/[name] 详情页一致的视觉规格 */
export function Breadcrumbs({ items }: { items: Crumb[] }) {
  return (
    <div className="text-[13px] text-[var(--text-3)] mb-4">
      {items.map((item, i) => {
        const isLast = i === items.length - 1;
        return (
          <span key={i}>
            {item.href && !isLast ? (
              <Link href={item.href} className="hover:text-[var(--text-1)]">
                {item.label}
              </Link>
            ) : (
              <span className={isLast ? "" : "hover:text-[var(--text-1)]"}>{item.label}</span>
            )}
            {!isLast && <span className="mx-1.5">/</span>}
          </span>
        );
      })}
    </div>
  );
}

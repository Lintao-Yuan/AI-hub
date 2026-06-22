"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

interface Tab {
  href: string;
  label: string;
}

interface Props {
  title: string;
  description?: string;
  tabs: Tab[];
  rightSlot?: React.ReactNode;
}

export function ResourceAdminTabs({ title, description, tabs, rightSlot }: Props) {
  const pathname = usePathname();

  return (
    <div className="mb-6">
      <div className="flex items-end justify-between mb-3">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text-0)]">{title}</h1>
          {description && <p className="text-sm text-[var(--text-2)] mt-1">{description}</p>}
        </div>
        {rightSlot}
      </div>
      <div className="flex gap-1 border-b border-[var(--border)]">
        {tabs.map((t) => {
          const active = pathname === t.href;
          return (
            <Link
              key={t.href}
              href={t.href}
              className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors ${
                active
                  ? "border-[var(--accent)] text-[var(--accent)]"
                  : "border-transparent text-[var(--text-2)] hover:text-[var(--text-1)]"
              }`}
            >
              {t.label}
            </Link>
          );
        })}
      </div>
    </div>
  );
}

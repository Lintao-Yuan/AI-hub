"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AuthGuard } from "@/components/auth/AuthGuard";

interface NavItem {
  href: string;
  label: string;
  icon: string;
  soon?: boolean;
}

interface NavGroup {
  group: string;
  items: NavItem[];
}

const adminGroups: NavGroup[] = [
  {
    group: "总览",
    items: [{ href: "/admin", label: "仪表盘", icon: "📊" }],
  },
  {
    group: "资源管理",
    items: [
      { href: "/admin/skills", label: "Skill", icon: "⚡" },
      { href: "/admin/mcp", label: "MCP", icon: "🔌" },
      { href: "/admin/plugins", label: "Plugin", icon: "🧩" },
      { href: "/admin/apps", label: "应用", icon: "🔗" },
    ],
  },
  {
    group: "用户与组织",
    items: [
      { href: "/admin/users", label: "用户管理", icon: "⚙️" },
      { href: "/admin/user-analytics", label: "用户行为分析", icon: "👥" },
      { href: "/admin/departments", label: "部门管理", icon: "🏢" },
    ],
  },
  {
    group: "系统",
    items: [
      { href: "/admin/events", label: "操作历史", icon: "📜" },
      { href: "/admin/reports", label: "报告中心", icon: "📊" },
      { href: "/admin/sync", label: "飞书同步", icon: "🔄" },
    ],
  },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <AuthGuard requireAdmin>
      <div className="flex">
        <aside className="w-[220px] border-r border-[var(--border)] min-h-[calc(100vh-60px)] p-4">
          {adminGroups.map((g) => (
            <div key={g.group} className="mb-4">
              <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-3)] mb-2 px-3">
                {g.group}
              </h2>
              {g.items.map((link) => {
                const isActive =
                  link.href === "/admin"
                    ? pathname === "/admin"
                    : pathname === link.href || pathname.startsWith(link.href + "/");
                if (link.soon) {
                  return (
                    <div
                      key={link.href}
                      className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm text-[var(--text-3)] cursor-not-allowed mb-0.5"
                      title="即将上线"
                    >
                      <span className="text-base">{link.icon}</span>
                      <span className="flex-1">{link.label}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-muted)]">Soon</span>
                    </div>
                  );
                }
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition-colors mb-0.5 ${
                      isActive
                        ? "bg-indigo-50 dark:bg-indigo-900/20 text-indigo-600 dark:text-indigo-400 font-medium"
                        : "text-[var(--text-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-1)]"
                    }`}
                  >
                    <span className="text-base">{link.icon}</span>
                    {link.label}
                  </Link>
                );
              })}
            </div>
          ))}
        </aside>
        <div className="flex-1 p-8">{children}</div>
      </div>
    </AuthGuard>
  );
}

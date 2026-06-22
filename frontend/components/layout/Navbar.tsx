"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import { useAuth } from "@/lib/auth";
import { useState } from "react";
import { ScopeBar } from "./ScopeBar";

const navLinks: { href: string; label: string; soon?: boolean }[] = [
  { href: "/skills", label: "Skills" },
  { href: "/mcp", label: "MCP" },
  { href: "/plugins", label: "Plugins" },
  { href: "/apps", label: "应用" },
];

// ScopeBar + Tab nav 在所有页面都显示(用户要求全局可见,无论首页/列表/详情/发布/admin/profile)
function isListPath(_pathname: string): boolean {
  return true;
}

export function Navbar() {
  const pathname = usePathname();
  const { user, loading, login, logout } = useAuth();
  const { theme, setTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const isAdmin = user?.role === "admin" || user?.role === "super_admin";
  const showScopeRow = !!user && isListPath(pathname);
  const showTabRow = isListPath(pathname);

  return (
    <nav className="sticky top-0 z-50 bg-[var(--bg-surface)]/80 backdrop-blur-xl border-b border-[var(--border)]">
      {/* 单行 Navbar:Logo + (ScopeBar + Tabs) + Actions。
          desktop 118px 让 V4 双胶囊堆栈有 ~14px 上下呼吸;mobile 60px 紧凑。 */}
      <div className="h-[60px] md:h-[118px] flex items-center gap-6 px-6 md:px-10">
        {/* Left: Logo */}
        <div className="flex items-center gap-3">
          <Link href="/" className="flex items-center" aria-label="HCT Hub 首页">
            <img
              src="/hct-hub-logo.svg"
              alt="HCT Hub"
              className="h-14 md:h-20 w-auto object-contain"
              draggable={false}
            />
          </Link>
        </div>

        {/* Center: ScopeBar (上) + Tabs (下) 垂直两行 */}
        <div className="hidden md:flex flex-1 items-center justify-center min-w-0">
          <div className="flex flex-col items-center gap-2">
            {showScopeRow && <ScopeBar />}
            {showTabRow && (
              <div className="inline-flex items-center rounded-full bg-[var(--bg-surface)] p-1 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_6px_20px_-6px_rgba(0,0,0,0.08),0_0_0_1px_rgba(0,0,0,0.04)]">
                {navLinks.map((link) => {
                  const active = pathname === link.href || pathname.startsWith(link.href + "/");
                  if (link.soon) {
                    return (
                      <span
                        key={link.href}
                        className="px-3.5 py-1.5 text-[12.5px] font-medium text-[var(--text-3)] cursor-not-allowed inline-flex items-center gap-1.5"
                        title="即将上线"
                      >
                        {link.label}
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-muted)] text-[var(--text-3)]">
                          Soon
                        </span>
                      </span>
                    );
                  }
                  return (
                    <Link
                      key={link.href}
                      href={link.href}
                      className={`px-3.5 py-1.5 text-[12.5px] rounded-full transition-colors whitespace-nowrap ${
                        active
                          ? "bg-[#0F0F0F] text-[#FAF6F0] font-semibold shadow-[0_1px_2px_rgba(0,0,0,0.1),0_8px_24px_-8px_rgba(0,0,0,0.25)]"
                          : "font-medium text-[var(--text-2)] hover:bg-[var(--bg-muted)] hover:text-[var(--text-1)]"
                      }`}
                    >
                      {link.label}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right: Actions */}
        <div className="flex items-center gap-3">
          <Link
            href="/docs/cli"
            className="hidden md:inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-sm font-semibold bg-zinc-100 text-zinc-700 border border-zinc-200 hover:bg-zinc-200 hover:text-zinc-900 transition-colors"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M2 3h6a4 4 0 014 4v14a3 3 0 00-3-3H2z" /><path d="M22 3h-6a4 4 0 00-4 4v14a3 3 0 013-3h7z" /></svg>
            使用教程
          </Link>

          {user && (
            <Link
              href="/publish"
              className="hidden md:inline-flex items-center px-4 py-1.5 rounded-full text-sm font-semibold bg-zinc-900 text-white hover:bg-zinc-700 transition-colors"
            >
              发布
            </Link>
          )}

          <button
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            className="w-8 h-8 flex items-center justify-center rounded-md text-[var(--text-2)] hover:bg-[var(--bg-muted)] transition-colors"
            aria-label="切换主题"
          >
            {theme === "dark" ? "☀️" : "🌙"}
          </button>

          {!loading && (
            user ? (
              <div className="relative">
                <button
                  onClick={() => setProfileOpen(!profileOpen)}
                  className="w-8 h-8 rounded-full overflow-hidden bg-[#6366F1] flex items-center justify-center text-white text-sm font-medium hover:opacity-90 transition-opacity"
                  aria-label="用户菜单"
                >
                  {user.avatar_url ? (
                    <img src={user.avatar_url} alt={user.name} className="w-full h-full object-cover" />
                  ) : (
                    user.name?.charAt(0) || "U"
                  )}
                </button>
                {profileOpen && (
                  <>
                    <div className="fixed inset-0 z-40" onClick={() => setProfileOpen(false)} />
                    <div className="absolute right-0 top-10 z-50 w-64 bg-[var(--bg-surface)] border border-[var(--border)] rounded-xl shadow-lg overflow-hidden">
                      <div className="px-4 py-3 border-b border-[var(--border)] bg-[var(--bg-muted)]/40">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-full overflow-hidden bg-[#6366F1] flex items-center justify-center text-white text-sm font-semibold flex-shrink-0">
                            {user.avatar_url ? (
                              <img src={user.avatar_url} alt={user.name} className="w-full h-full object-cover" />
                            ) : (
                              user.name?.charAt(0) || "U"
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-[var(--text-0)] truncate">{user.name}</p>
                            <p className="text-xs text-[var(--text-3)] truncate">{user.email}</p>
                            {isAdmin && (
                              <span className="inline-block mt-1 text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400 font-medium">
                                {user.role === "super_admin" ? "超级管理员" : "管理员"}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="px-2 py-2 border-b border-[var(--divider)]">
                        <div className="px-2 pb-1 text-[10px] uppercase tracking-wider text-[var(--text-3)] font-medium">
                          我的资源
                        </div>
                        <Link
                          href="/me?tab=skills"
                          onClick={() => setProfileOpen(false)}
                          className="flex items-center gap-2.5 px-2.5 py-1.5 text-sm text-[var(--text-1)] hover:bg-[var(--bg-muted)] rounded-md transition-colors"
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" />
                          我的 Skills
                        </Link>
                        <Link
                          href="/me?tab=mcp"
                          onClick={() => setProfileOpen(false)}
                          className="flex items-center gap-2.5 px-2.5 py-1.5 text-sm text-[var(--text-1)] hover:bg-[var(--bg-muted)] rounded-md transition-colors"
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                          我的 MCP
                        </Link>
                        <Link
                          href="/me?tab=plugins"
                          onClick={() => setProfileOpen(false)}
                          className="flex items-center gap-2.5 px-2.5 py-1.5 text-sm text-[var(--text-1)] hover:bg-[var(--bg-muted)] rounded-md transition-colors"
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-fuchsia-500" />
                          我的 Plugins
                        </Link>
                      </div>

                      <div className="py-1">
                        <Link
                          href="/profile"
                          onClick={() => setProfileOpen(false)}
                          className="flex items-center gap-2.5 px-4 py-2 text-sm text-[var(--text-1)] hover:bg-[var(--bg-muted)] transition-colors"
                        >
                          <svg className="w-4 h-4 text-[var(--text-3)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.6}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0ZM4.5 20.25a7.5 7.5 0 0 1 15 0v.75H4.5v-.75Z" />
                          </svg>
                          个人中心
                        </Link>
                        {isAdmin && (
                          <Link
                            href="/admin"
                            onClick={() => setProfileOpen(false)}
                            className="flex items-center gap-2.5 px-4 py-2 text-sm text-[var(--text-1)] hover:bg-[var(--bg-muted)] transition-colors"
                          >
                            <svg className="w-4 h-4 text-[var(--text-3)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.6}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
                            </svg>
                            管理后台
                          </Link>
                        )}
                      </div>

                      <div className="border-t border-[var(--divider)] py-1">
                        <button
                          onClick={() => { setProfileOpen(false); logout(); }}
                          className="w-full flex items-center gap-2.5 px-4 py-2 text-sm text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                        >
                          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.6}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 9V5.25A2.25 2.25 0 0 0 13.5 3h-6a2.25 2.25 0 0 0-2.25 2.25v13.5A2.25 2.25 0 0 0 7.5 21h6a2.25 2.25 0 0 0 2.25-2.25V15M12 9l-3 3m0 0 3 3m-3-3h12.75" />
                          </svg>
                          退出登录
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <button
                onClick={login}
                className="px-4 py-1.5 rounded-lg text-sm font-medium bg-[#6366F1] text-white hover:bg-[#5558E6] transition-colors"
              >
                登录
              </button>
            )
          )}

          <button
            onClick={() => setMobileOpen(!mobileOpen)}
            className="md:hidden w-8 h-8 flex items-center justify-center rounded-md text-[var(--text-2)] hover:bg-[var(--bg-muted)] transition-colors"
            aria-label="菜单"
          >
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
              {mobileOpen ? (
                <path d="M4 4L14 14M14 4L4 14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              ) : (
                <path d="M3 5H15M3 9H15M3 13H15" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              )}
            </svg>
          </button>
        </div>
      </div>

      {/* Mobile nav dropdown */}
      {mobileOpen && (
        <div className="absolute top-[60px] left-0 right-0 bg-[var(--bg-surface)] border-b border-[var(--border)] p-4 flex flex-col gap-1 md:hidden shadow-lg">
          {showScopeRow && (
            <div className="pb-2 mb-2 border-b border-[var(--divider)]">
              <ScopeBar />
            </div>
          )}
          {navLinks.map((link) => {
            const active =
              link.href === "/"
                ? pathname === "/"
                : pathname === link.href || pathname.startsWith(link.href + "/");
            if (link.soon) {
              return (
                <span
                  key={link.href}
                  className="px-3 py-2 rounded-md text-sm font-medium text-[var(--text-3)] flex items-center gap-1.5"
                >
                  {link.label}
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-muted)]">Soon</span>
                </span>
              );
            }
            return (
              <Link
                key={link.href}
                href={link.href}
                onClick={() => setMobileOpen(false)}
                className={`px-3 py-2 rounded-md text-sm font-medium transition-colors ${
                  active
                    ? "bg-[var(--bg-muted)] text-[var(--text-0)]"
                    : "text-[var(--text-2)] hover:text-[var(--text-0)]"
                }`}
              >
                {link.label}
              </Link>
            );
          })}
          <Link
            href="/me"
            onClick={() => setMobileOpen(false)}
            className="px-3 py-2 rounded-md text-sm font-medium text-[var(--text-2)] hover:text-[var(--text-0)]"
          >
            我的
          </Link>
          <Link
            href="/publish"
            onClick={() => setMobileOpen(false)}
            className="px-3 py-2 rounded-md text-sm font-medium text-[var(--text-2)] hover:text-[var(--text-0)]"
          >
            发布
          </Link>
          <Link
            href="/docs/cli"
            onClick={() => setMobileOpen(false)}
            className="px-3 py-2 rounded-md text-sm font-medium text-[var(--text-2)] hover:text-[var(--text-0)]"
          >
            使用教程
          </Link>
          {isAdmin && (
            <Link
              href="/admin"
              onClick={() => setMobileOpen(false)}
              className={`px-3 py-2 rounded-md text-sm font-medium transition-colors ${
                pathname.startsWith("/admin")
                  ? "bg-[var(--bg-muted)] text-[var(--text-0)]"
                  : "text-[var(--text-2)] hover:text-[var(--text-0)]"
              }`}
            >
              管理后台
            </Link>
          )}
        </div>
      )}

      {/* 未登录用户提示:登录后才能享受按部门筛选、收藏、安装等完整功能 */}
      {!loading && !user && (
        <div className="border-t border-amber-200/60 bg-gradient-to-r from-amber-50/80 to-orange-50/80 dark:from-amber-900/15 dark:to-orange-900/15">
          <div className="max-w-7xl mx-auto px-6 py-1.5 flex items-center justify-center gap-2 text-[12px] text-amber-900 dark:text-amber-200">
            <span>👋 当前未登录,可以浏览资源,</span>
            <button onClick={login} className="font-semibold underline-offset-2 hover:underline">
              点击登录
            </button>
            <span>解锁部门筛选、收藏、安装、发布等完整功能</span>
          </div>
        </div>
      )}
    </nav>
  );
}

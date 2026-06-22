"use client";

import Link from "next/link";
import { useAuth } from "@/lib/auth";

interface PublishCardProps {
  href: string;
  icon: React.ReactNode;
  title: string;
  description: string;
  cta: string;
  disabled?: boolean;
  accent: string;
  hint?: string;
}

function PublishCard({ href, icon, title, description, cta, disabled, accent, hint }: PublishCardProps) {
  const inner = (
    <div className={`h-full p-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border)] shadow-[var(--card-shadow)] transition-all duration-200 ${disabled ? "opacity-60" : "hover:-translate-y-1 hover:shadow-[var(--card-hover-shadow)] hover:border-[var(--accent)]"}`}>
      <div className={`w-12 h-12 rounded-xl flex items-center justify-center mb-4 ${accent}`}>{icon}</div>
      <div className="flex items-center gap-2 mb-2">
        <h3 className="text-lg font-bold text-[var(--text-0)]">{title}</h3>
        {disabled && (
          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">
            仅管理员
          </span>
        )}
      </div>
      <p className="text-sm text-[var(--text-2)] leading-relaxed mb-4">{description}</p>
      {hint && <p className="text-xs text-[var(--text-3)] mb-4">{hint}</p>}
      <span className={`text-sm font-medium ${disabled ? "text-[var(--text-3)]" : "text-[var(--accent)]"}`}>{cta} →</span>
    </div>
  );
  if (disabled) return <div className="cursor-not-allowed">{inner}</div>;
  return <Link href={href}>{inner}</Link>;
}

export default function PublishLandingPage() {
  const { user, loading: authLoading } = useAuth();

  if (authLoading) {
    return (
      <div className="max-w-5xl mx-auto px-6 md:px-10 py-12 text-[var(--text-3)]">
        加载中...
      </div>
    );
  }
  if (!user) {
    return (
      <div className="max-w-5xl mx-auto px-6 md:px-10 py-12">
        <header className="mb-8">
          <h1 className="font-display text-[36px] text-[var(--text-0)] mb-2">发布</h1>
          <p className="text-[var(--text-2)] font-light">选择要发布的资源类型,把你的 AI 资源分享给团队。</p>
        </header>
        <div className="text-center py-16 border border-dashed border-[var(--border)] rounded-2xl">
          <p className="text-[var(--text-2)] mb-4">请先登录后才能发布资源</p>
          <Link
            href="/auth/login"
            className="inline-block px-5 py-2 rounded-lg bg-[var(--accent)] text-white text-sm font-medium hover:opacity-90 transition-opacity"
          >
            前往登录
          </Link>
        </div>
      </div>
    );
  }

  const isAdmin = user?.role === "admin" || user?.role === "super_admin";

  return (
    <div className="max-w-5xl mx-auto px-6 md:px-10 py-12">
      <header className="mb-8">
        <h1 className="font-display text-[36px] text-[var(--text-0)] mb-2">发布</h1>
        <p className="text-[var(--text-2)] font-light">选择要发布的资源类型,把你的 AI 资源分享给团队。</p>
      </header>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5 mb-8">
        <PublishCard
          href="/publish/skill"
          title="发布 Skill"
          description="把 SKILL.md 包上传到平台,审核通过后全公司同事都能 hctctl add 一键装到自己的 Claude / Cursor / Codex。"
          hint="任何人都可发布。"
          cta="立即发布"
          accent="bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300"
          icon={<svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" /></svg>}
        />
        <PublishCard
          href={isAdmin ? "/publish/mcp" : "#"}
          disabled={!isAdmin}
          title="申请 MCP"
          description="把现有 MCP Server(stdio / HTTP)接入平台,挂出去后全公司同事可一键安装并直接在 Agent 中调用。"
          hint={isAdmin ? "你是管理员,可直接录入。" : "需求请在飞书群联系管理员录入。"}
          cta={isAdmin ? "录入 MCP" : "需管理员"}
          accent="bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300"
          icon={<svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 2L2 7l10 5 10-5-10-5z" /><path d="M2 17l10 5 10-5" /><path d="M2 12l10 5 10-5" /></svg>}
        />
        <PublishCard
          href="/publish/plugin"
          title="收录 Plugin"
          description="提交 GitHub 上现成的 Claude Code / Codex 插件仓库地址,平台扫描 plugin.json 并审核后上架,无需自己维护。"
          hint="任何人都可提交。"
          cta="立即提交"
          accent="bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300"
          icon={<svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 7h6v6h-6zM4 11h6v6H4z" /><path d="M14 17h6M4 7h6" /></svg>}
        />
        <PublishCard
          href={isAdmin ? "/publish/apps" : "#"}
          disabled={!isAdmin}
          title="发布 应用"
          description="登记一个公司内网 Web 系统(看板、平台、内部工具)的入口,同事在「应用」页一键直达,免安装。"
          hint={isAdmin ? "你是管理员,可直接录入。" : "需求请在飞书群联系管理员录入。"}
          cta={isAdmin ? "录入应用" : "需管理员"}
          accent="bg-sky-100 text-sky-700 dark:bg-sky-900/30 dark:text-sky-300"
          icon={<svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71" /><path d="M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71" /></svg>}
        />
      </div>
    </div>
  );
}

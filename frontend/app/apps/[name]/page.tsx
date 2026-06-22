"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, API_BASE } from "@/lib/api";
import type { InternalApp } from "@/lib/types";
import { CategoryBadge } from "@/components/ui/CategoryBadge";
import { MarkdownRenderer } from "@/components/ui/MarkdownRenderer";
import { Breadcrumbs } from "@/components/ui/Breadcrumbs";
import { AppCommentSection } from "@/components/comments/AppCommentSection";

const fullIconUrl = (u: string | null): string | null => {
  if (!u) return null;
  return u.startsWith("http") ? u : `${API_BASE}${u}`;
};

export default function AppDetailPage({ params }: { params: { name: string } }) {
  const { name } = params;
  const [app, setApp] = useState<InternalApp | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const data = await api.get<InternalApp>(`/api/apps/${name}`);
        setApp(data);
      } catch {
        setNotFound(true);
      } finally {
        setLoading(false);
      }
    })();
  }, [name]);

  const copyUrl = async () => {
    if (!app) return;
    try {
      await navigator.clipboard.writeText(app.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore
    }
  };

  const trackOpen = () => {
    // 点击埋点已下线;按钮保留 onClick 占位,兼容后续可能加回
  };

  if (loading) {
    return <main className="max-w-4xl mx-auto px-6 py-12 text-[var(--text-3)]">加载中…</main>;
  }
  if (notFound || !app) {
    return (
      <main className="max-w-4xl mx-auto px-6 py-20 text-center">
        <h1 className="text-2xl font-bold text-[var(--text-0)] mb-3">未找到应用</h1>
        <Link href="/apps" className="text-[var(--accent)] hover:underline">
          ← 返回应用列表
        </Link>
      </main>
    );
  }

  return (
    <main className="max-w-6xl mx-auto px-6 md:px-10 py-10">
      {/* 顶部导航 */}
      <Breadcrumbs
        items={[
          { label: "首页", href: "/" },
          { label: "应用", href: "/apps" },
          { label: app.display_name },
        ]}
      />

      {/* Hero 横条:图标 + 标题 + 描述 + meta */}
      <header className="flex items-start gap-5 mt-6 mb-10">
        <div className="w-14 h-14 rounded-2xl flex items-center justify-center text-[26px] font-bold shrink-0 overflow-hidden"
          style={
            app.icon_url
              ? { background: "var(--bg-muted)" }
              : {
                  background: "linear-gradient(135deg, #F59E0B24, #F59E0B0A)",
                  border: "1.5px solid #F59E0B3D",
                  color: "#F59E0B",
                }
          }
        >
          {app.icon_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={fullIconUrl(app.icon_url)!} alt="" className="w-full h-full object-cover" />
          ) : (
            app.icon_emoji || app.display_name.charAt(0).toUpperCase()
          )}
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="text-[40px] md:text-[48px] font-bold text-[var(--text-0)] leading-[1.02] tracking-tight">
            {app.display_name}
          </h1>
          <div className="flex items-center gap-3 flex-wrap mt-3 text-[12.5px] text-[var(--text-2)]">
            {app.owner_name && (
              <span>by <span className="text-[var(--text-0)] font-semibold">@{app.owner_name}</span></span>
            )}
            {app.owner_team && (
              <>
                <span className="w-[3px] h-[3px] rounded-full bg-[var(--text-3)]" />
                <span>{app.owner_team}</span>
              </>
            )}
            {app.category && (
              <>
                <span className="w-[3px] h-[3px] rounded-full bg-[var(--text-3)]" />
                <CategoryBadge value={app.category} />
              </>
            )}
          </div>
          {app.description && (
            <p className="text-[16px] text-[var(--text-2)] mt-3 max-w-3xl">
              {app.description}
            </p>
          )}
        </div>
      </header>

      {/* 两栏:左主区 + 右 sticky 侧栏 */}
      <div className="grid lg:grid-cols-[1fr_360px] gap-8">
        {/* 左:详细介绍 + 变更记录 + 评论 */}
        <div className="space-y-6 min-w-0">
          {/* 详细介绍 */}
          {app.description_zh && (
            <section className="rounded-2xl bg-[var(--bg-surface)] p-8 md:p-10 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_12px_32px_-12px_rgba(0,0,0,0.10),0_0_0_1px_rgba(0,0,0,0.04)]">
              <h2 className="text-[20px] font-bold tracking-tight mb-4 text-[var(--text-0)]">详细介绍</h2>
              <div className="prose prose-sm dark:prose-invert max-w-none">
                <MarkdownRenderer content={app.description_zh} />
              </div>
            </section>
          )}

          {/* 变更记录 */}
          <section className="rounded-2xl bg-[var(--bg-surface)] p-8 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_12px_32px_-12px_rgba(0,0,0,0.10),0_0_0_1px_rgba(0,0,0,0.04)]">
            <h2 className="text-[18px] font-bold mb-4 text-[var(--text-0)]">变更记录</h2>
            {app.changelog.length === 0 ? (
              <div className="text-[13px] text-[var(--text-3)]">
                暂无变更记录。最近更新:{new Date(app.updated_at).toLocaleString("zh-CN")}
              </div>
            ) : (
              <ul className="space-y-3 text-[13.5px]">
                {[...app.changelog].reverse().map((entry, i) => (
                  <li key={i} className="flex gap-3">
                    <div className={`w-1.5 h-1.5 rounded-full mt-2 shrink-0 ${i === 0 ? "bg-emerald-500" : "bg-[var(--text-3)]/40"}`} />
                    <div>
                      <div className="text-[11px] text-[var(--text-3)]">
                        {new Date(entry.at).toLocaleString("zh-CN")}
                        {entry.by && ` · ${entry.by}`}
                      </div>
                      <div className="text-[var(--text-1)]">{entry.note}</div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* 评论 */}
          <AppCommentSection name={app.name} />
        </div>

        {/* 右:Sticky Sidebar */}
        <aside className="space-y-4 lg:sticky lg:top-6 self-start">
          {/* 打开 URL 卡 */}
          <div className="rounded-2xl bg-[var(--bg-surface)] p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_12px_32px_-12px_rgba(0,0,0,0.10),0_0_0_1px_rgba(0,0,0,0.04)]">
            <h3 className="text-[11px] font-bold tracking-[0.18em] uppercase text-[var(--text-3)] mb-3">打开应用</h3>
            <a
              href={app.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={trackOpen}
              className="inline-flex items-center justify-center gap-2 w-full px-5 py-3 rounded-full bg-[#0F0F0F] text-[#FAF6F0] text-[14px] font-semibold shadow-[0_1px_2px_rgba(0,0,0,0.1),0_12px_32px_-8px_rgba(0,0,0,0.35)] hover:shadow-[0_1px_2px_rgba(0,0,0,0.1),0_16px_40px_-8px_rgba(0,0,0,0.45)] hover:-translate-y-0.5 transition no-underline"
            >
              ↗ 打开 {app.display_name}
            </a>
            <div className="text-[11px] text-[var(--text-3)] mt-3 font-mono break-all">
              {app.url}
            </div>
            <button
              onClick={copyUrl}
              className="text-[12px] text-[var(--text-2)] hover:text-[var(--text-0)] mt-3 inline-flex items-center gap-1.5"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
              {copied ? "✓ 已复制" : "复制链接"}
            </button>
          </div>

          {/* 元信息卡 */}
          <div className="rounded-2xl bg-[var(--bg-surface)] p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_12px_32px_-12px_rgba(0,0,0,0.10),0_0_0_1px_rgba(0,0,0,0.04)]">
            <dl className="space-y-2 text-[12.5px]">
              {app.category && (
                <div className="flex justify-between"><dt className="text-[var(--text-3)]">分类</dt><dd className="font-medium text-[var(--text-1)]">{app.category}</dd></div>
              )}
              {app.owner_name && (
                <div className="flex justify-between"><dt className="text-[var(--text-3)]">负责人</dt><dd className="font-medium text-[var(--text-1)]">@{app.owner_name}</dd></div>
              )}
              {app.owner_team && (
                <div className="flex justify-between"><dt className="text-[var(--text-3)]">部门</dt><dd className="font-medium text-[var(--text-1)]">{app.owner_team}</dd></div>
              )}
              <div className="flex justify-between"><dt className="text-[var(--text-3)]">更新</dt><dd className="font-medium text-[var(--text-1)]">{new Date(app.updated_at).toLocaleDateString("zh-CN")}</dd></div>
            </dl>
          </div>
        </aside>
      </div>
    </main>
  );
}

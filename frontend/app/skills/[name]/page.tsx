"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import { CommentSection } from "@/components/comments/CommentSection";
import { MarkdownRenderer } from "@/components/ui/MarkdownRenderer";
import { Skeleton } from "@/components/ui/Skeleton";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { getCliBootstrap } from "@/lib/cliBootstrap";
import { GITHUB_REPO, GITHUB_BRANCH } from "@/lib/config";
import { copyToClipboard, buildShareUrl } from "@/lib/share";
import { useToast } from "@/components/ui/Toast";
import type { Skill, SkillContent } from "@/lib/types";
import { CategoryBadge } from "@/components/ui/CategoryBadge";
import { OwnerDeptBadge } from "@/components/ui/OwnerDeptBadge";
import { CodeBlock } from "@/components/ui/CodeBlock";
import { RESOURCE_CATEGORIES } from "@/lib/categories";
import { Breadcrumbs } from "@/components/ui/Breadcrumbs";

/* ───── helpers ───── */

function relativeTime(dateStr: string): string {
  const now = Date.now();
  const then = new Date(dateStr).getTime();
  const diff = now - then;
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return "刚刚";
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} 天前`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} 个月前`;
  return `${Math.floor(months / 12)} 年前`;
}

function statusLabel(status: string): { text: string; color: string } {
  switch (status) {
    case "published":
      return { text: "已发布", color: "bg-emerald-500/10 text-emerald-600" };
    case "pending":
      return { text: "待审核", color: "bg-amber-500/10 text-amber-600" };
    case "draft":
      return { text: "草稿", color: "bg-gray-500/10 text-gray-500" };
    case "rejected":
      return { text: "已拒绝", color: "bg-red-500/10 text-red-600" };
    default:
      return { text: status, color: "bg-gray-500/10 text-gray-500" };
  }
}


function base64urlEncode(s: string): string {
  if (typeof window === "undefined") return "";
  const utf8 = new TextEncoder().encode(s);
  let binary = "";
  for (const b of utf8) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function buildSkillProtocolUrl(action: "install" | "update" | "uninstall", name: string): string {
  const payload = base64urlEncode(JSON.stringify({ name, bootstrap: getCliBootstrap() }));
  return `hctctl://${action}?type=skill&payload=${payload}`;
}

/* ───── page ───── */

export default function SkillDetailPage() {
  const params = useParams();
  const name = params.name as string;
  const { user } = useAuth();
  const { showToast } = useToast();

  const [skill, setSkill] = useState<Skill | null>(null);
  const [content, setContent] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [installed, setInstalled] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  type DeployStatus =
    | { kind: "idle" }
    | { kind: "polling"; baseline: number; elapsed: number; mode: "install" | "update" | "uninstall" }
    | { kind: "success" }
    | { kind: "update-success" }
    | { kind: "uninstall-success" }
    | { kind: "timeout" }
    | { kind: "uninstall-timeout" };
  const [deployStatus, setDeployStatus] = useState<DeployStatus>({ kind: "idle" });

  const [starred, setStarred] = useState(false);

  // 版本更新记录
  interface VersionEntry {
    id?: number;
    version: string;
    changelog: string | null;
    git_commit_sha: string | null;
    commit_url: string | null;
    author_id: number | null;
    author_name: string | null;
    created_at: string | null;
    is_current?: boolean;
    is_yanked?: boolean;
  }
  const [versions, setVersions] = useState<VersionEntry[]>([]);
  const [showAllVersions, setShowAllVersions] = useState(false);
  // 当前活跃版本(由后端 current_version_id 决定,而非列表第一项)
  const currentVersion = versions.find((v) => v.is_current) ?? versions[0];

  useEffect(() => {
    setLoading(true);
    Promise.all([
      api.get<Skill>(`/api/skills/${name}`).catch(() => null),
      api.get<SkillContent>(`/api/skills/${name}/content`).catch(() => null),
      api.get<{ items: VersionEntry[] }>(`/api/skills/${name}/version-history`).catch(() => null),
      api.get<{ installed: boolean }>(`/api/skills/${name}/me-installed`).catch(() => null),
    ])
      .then(([skillData, contentData, versionData, installStatus]) => {
        if (skillData) setSkill(skillData);
        if (contentData) {
          // Strip YAML frontmatter before rendering
          let md = contentData.content;
          if (md.startsWith('---')) {
            const endIdx = md.indexOf('---', 3);
            if (endIdx > 0) md = md.slice(endIdx + 3).trim();
          }
          setContent(md);
        }
        if (versionData?.items) setVersions(versionData.items);
        if (installStatus) setInstalled(installStatus.installed);
      })
      .finally(() => setLoading(false));
  }, [name]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ── actions ── */

  const handleInstall = async () => {
    if (!skill) return;
    setActionLoading(true);
    setInstalled(true); // optimistic
    try {
      await api.post(`/api/skills/${name}/install`, { source: "web" });
      setSkill((s) => s ? { ...s, install_count: s.install_count + 1 } : s);
    } catch {
      setInstalled(false);
    }
    setActionLoading(false);
  };

  const handleUninstall = async () => {
    if (!skill) return;
    setActionLoading(true);
    setInstalled(false); // optimistic
    try {
      await api.delete(`/api/skills/${name}/install`);
      setSkill((s) => s ? { ...s, install_count: Math.max(0, s.install_count - 1) } : s);
    } catch {
      setInstalled(true);
    }
    setActionLoading(false);
  };

  const startPollingForInstall = (mode: "install" | "update" = "install") => {
    if (!skill) return;
    const baseline = skill.install_count;
    setDeployStatus({ kind: "polling", baseline, elapsed: 0, mode });
    const start = Date.now();
    const timer = setInterval(async () => {
      const elapsed = Math.floor((Date.now() - start) / 1000);
      try {
        const status = await api.get<{ installed: boolean }>(
          `/api/skills/${name}/me-installed`,
        );
        if (status.installed) {
          try {
            const fresh = await api.get<Skill>(`/api/skills/${name}`);
            setSkill(fresh);
          } catch { /* ignore */ }
          setDeployStatus({ kind: mode === "update" ? "update-success" : "success" });
          clearInterval(timer);
          return;
        }
      } catch { /* ignore */ }
      if (elapsed >= 30) {
        setDeployStatus({ kind: "timeout" });
        clearInterval(timer);
        return;
      }
      setDeployStatus({ kind: "polling", baseline, elapsed, mode });
    }, 2000);
  };

  const startPollingForUninstall = () => {
    if (!skill) return;
    const baseline = skill.install_count;
    setDeployStatus({ kind: "polling", baseline, elapsed: 0, mode: "uninstall" });
    const start = Date.now();
    const timer = setInterval(async () => {
      const elapsed = Math.floor((Date.now() - start) / 1000);
      try {
        const status = await api.get<{ installed: boolean }>(
          `/api/skills/${name}/me-installed`,
        );
        if (!status.installed) {
          try {
            const fresh = await api.get<Skill>(`/api/skills/${name}`);
            setSkill(fresh);
          } catch { /* ignore */ }
          setDeployStatus({ kind: "uninstall-success" });
          clearInterval(timer);
          return;
        }
      } catch { /* ignore */ }
      if (elapsed >= 30) {
        setDeployStatus({ kind: "uninstall-timeout" });
        clearInterval(timer);
        return;
      }
      setDeployStatus({ kind: "polling", baseline, elapsed, mode: "uninstall" });
    }, 2000);
  };

  const copyCommand = () => {
    const cmd = `hctctl skill add ${name}`;
    copyToClipboard(cmd);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleStar = async () => {
    if (!user) {
      showToast("请先登录后再收藏", "info");
      return;
    }
    const prev = starred;
    setStarred(!prev); // optimistic
    try {
      if (prev) {
        await api.delete(`/api/skills/${name}/star`);
        showToast("已取消收藏", "info");
      } else {
        await api.post(`/api/skills/${name}/star`);
        showToast("已收藏", "success");
      }
    } catch (e) {
      setStarred(prev); // rollback on error
      showToast(e instanceof Error ? e.message : "操作失败", "error");
    }
  };

  const handleShare = async () => {
    const url = buildShareUrl("skill", name);
    const ok = await copyToClipboard(url);
    showToast(ok ? "已复制分享链接" : "复制失败,请手动复制", ok ? "success" : "error");
  };

  /* ── loading skeleton ── */

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto px-6 py-12">
        <Skeleton className="h-4 w-20 mb-8" />
        <div className="flex flex-col lg:flex-row gap-10">
          {/* main */}
          <div className="flex-[7] min-w-0 space-y-5">
            <Skeleton className="h-10 w-2/3" />
            <Skeleton className="h-5 w-full" />
            <Skeleton className="h-14 w-full mt-4" />
            <Skeleton className="h-72 w-full mt-6" />
          </div>
          {/* sidebar */}
          <div className="flex-[3] space-y-5">
            <Skeleton className="h-36 w-full rounded-xl" />
            <Skeleton className="h-24 w-full rounded-xl" />
            <Skeleton className="h-24 w-full rounded-xl" />
            <Skeleton className="h-20 w-full rounded-xl" />
          </div>
        </div>
      </div>
    );
  }

  /* ── not found ── */

  if (!skill) {
    return (
      <div className="max-w-6xl mx-auto px-6 py-20 text-center">
        <h1 className="text-3xl font-bold text-[var(--text-0)] mb-3">未找到 Skill</h1>
        <p className="text-[var(--text-2)] mb-6">Skill &ldquo;{name}&rdquo; 不存在或已被移除。</p>
        <Link href="/skills" className="text-indigo-600 dark:text-indigo-400 hover:underline text-sm font-medium">
          ← 返回 Skill 列表
        </Link>
      </div>
    );
  }

  const status = statusLabel(skill.status);
  const githubUrl = skill.github_path
    ? `https://github.com/${GITHUB_REPO}/tree/${GITHUB_BRANCH}/${skill.github_path}`
    : null;

  return (
    <div className="max-w-6xl mx-auto px-6 py-10">
      <Breadcrumbs
        items={[
          { label: "首页", href: "/" },
          { label: "Skills", href: "/skills" },
          { label: skill.display_name || skill.name },
        ]}
      />

      {/* Hero 横条:图标 + 标题 + meta + 描述 + 右上角 收藏/分享 */}
      <header className="flex items-start gap-5 mt-6 mb-10">
        <div
          className="w-14 h-14 rounded-2xl flex items-center justify-center text-[26px] font-bold shrink-0"
          style={{
            background: "linear-gradient(135deg, #6366F124, #6366F10A)",
            border: "1.5px solid #6366F13D",
            color: "#6366F1",
          }}
        >
          {(skill.display_name || skill.name).charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="text-[40px] md:text-[48px] font-bold text-[var(--text-0)] leading-[1.02] tracking-tight">
            {skill.display_name || skill.name}
          </h1>
          {skill.name && (
            <div className="font-mono text-[14px] md:text-[15px] text-[var(--text-3)] mt-1.5">
              {skill.name}
            </div>
          )}
          {(skill.description_zh || skill.description) && (
            <div className="text-[16px] text-[var(--text-2)] mt-3 max-w-3xl prose prose-sm dark:prose-invert max-w-none">
              <MarkdownRenderer content={skill.description_zh || skill.description || ""} />
            </div>
          )}
        </div>
        {/* 右上角 收藏 + 分享 */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={handleStar}
            className={`px-3 py-2 rounded-full text-[12px] font-medium border transition-colors ${starred ? "bg-amber-50 dark:bg-amber-900/20 border-amber-200 dark:border-amber-800 text-amber-600" : "border-[var(--border)] text-[var(--text-2)] hover:bg-[var(--bg-muted)]"}`}
            title={starred ? "取消收藏" : "收藏"}
          >
            {starred ? "★ 已收藏" : "☆ 收藏"}
          </button>
          <button
            onClick={handleShare}
            className="px-3 py-2 rounded-full text-[12px] font-medium border border-[var(--border)] text-[var(--text-2)] hover:bg-[var(--bg-muted)] transition-colors"
            title="复制分享链接"
          >
            ↗ 分享
          </button>
        </div>
      </header>

      <div className="grid lg:grid-cols-[1fr_360px] gap-8">
        {/* ══════════ Main Column ══════════ */}
        <div className="min-w-0 space-y-6">

          {/* File Tree + SKILL.md Content */}
          <section className="rounded-2xl bg-[var(--bg-surface)] p-8 md:p-10 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_12px_32px_-12px_rgba(0,0,0,0.10),0_0_0_1px_rgba(0,0,0,0.04)]">
            <h2 className="text-[11px] font-bold tracking-[0.2em] uppercase text-[var(--text-3)] mb-5">
              Skill 文档
            </h2>

            {/* File Tree — always show */}
            <div className="mb-4 p-4 rounded-xl bg-[var(--bg-muted)] border border-[var(--border)]">
              <div className="text-xs font-mono text-[var(--text-3)] mb-2">文件树</div>
              <div className="font-mono text-sm space-y-0.5">
                <div className="text-[var(--accent)]">SKILL.md</div>
                {skill?.files_json && (() => {
                  try {
                    const files: Record<string, string> = JSON.parse(skill.files_json);
                    const fileNames = Object.keys(files).filter(f => f !== 'SKILL.md').sort();
                    return fileNames.map(f => (
                      <div key={f} className="text-[var(--text-2)]">
                        {f.includes('/') ? (
                          <>
                            <span className="text-[var(--text-3)]">{f.substring(0, f.lastIndexOf('/') + 1)}</span>
                            <span>{f.substring(f.lastIndexOf('/') + 1)}</span>
                          </>
                        ) : f}
                      </div>
                    ));
                  } catch { return null; }
                })()}
              </div>
            </div>

            <div className="border border-[var(--border)] rounded-xl overflow-hidden">
              <div className="flex items-center gap-2 px-4 py-2.5 bg-[var(--bg-muted)] border-b border-[var(--border)]">
                <svg className="w-4 h-4 text-[var(--text-3)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
                <span className="font-mono text-sm text-[var(--text-2)]">SKILL.md</span>
              </div>
              <div className="p-6 lg:p-8 bg-white dark:bg-[var(--bg-surface)]">
                {content ? (
                  <MarkdownRenderer content={content} linkBase={`/skills/${skill.name}/files/`} />
                ) : (
                  <p className="text-[var(--text-3)] text-sm">暂无 SKILL.md 内容</p>
                )}
              </div>
            </div>

            {/* Comments */}
            <CommentSection type="skill" name={skill.name} />
          </section>
        </div>

        {/* ══════════ Sidebar ══════════ */}
        <aside className="min-w-0">
          <div className="lg:sticky lg:top-6 space-y-4">

            {/* 安装卡 */}
            <div className="rounded-2xl bg-[var(--bg-surface)] p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_12px_32px_-12px_rgba(0,0,0,0.10),0_0_0_1px_rgba(0,0,0,0.04)]">

              {/* Win / macOS 段 */}
              <div className="text-[11px] font-medium text-[var(--text-2)] mb-2">
                Win / macOS · 一键安装
              </div>

              {!user ? (
                <Link
                  href="/auth/login"
                  className="inline-flex items-center justify-center gap-2 w-full px-5 py-3 rounded-full bg-[#0F0F0F] text-[#FAF6F0] text-[14px] font-semibold shadow-[0_1px_2px_rgba(0,0,0,0.1),0_12px_32px_-8px_rgba(0,0,0,0.35)] hover:shadow-[0_1px_2px_rgba(0,0,0,0.1),0_16px_40px_-8px_rgba(0,0,0,0.45)] hover:-translate-y-0.5 transition no-underline"
                >
                  登录后安装
                </Link>
              ) : installed ? (
                <button
                  type="button"
                  disabled
                  title="该 Skill 已在本地,如需升级到最新版请点下方「更新」"
                  className="inline-flex items-center justify-center gap-2 w-full px-5 py-3 rounded-full bg-[var(--bg-muted)] border border-[var(--border)] text-[var(--text-3)] text-[14px] font-semibold cursor-not-allowed"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                  已安装
                </button>
              ) : (
                <a
                  href={buildSkillProtocolUrl("install", name)}
                  onClick={() => {
                    setInstalled(true);
                    setSkill((s) => s ? { ...s, install_count: s.install_count + 1 } : s);
                    startPollingForInstall("install");
                  }}
                  className="inline-flex items-center justify-center gap-2 w-full px-5 py-3 rounded-full bg-[#0F0F0F] text-[#FAF6F0] text-[14px] font-semibold shadow-[0_1px_2px_rgba(0,0,0,0.1),0_12px_32px_-8px_rgba(0,0,0,0.35)] hover:shadow-[0_1px_2px_rgba(0,0,0,0.1),0_16px_40px_-8px_rgba(0,0,0,0.45)] hover:-translate-y-0.5 transition no-underline"
                >
                  安装
                </a>
              )}

              {/* 更新按钮 — 走 update protocol,CLI 走 mode=update 强制 rm-rf 覆盖 */}
              {user && (
                <a
                  href={buildSkillProtocolUrl("update", name)}
                  onClick={() => {
                    startPollingForInstall("update");
                  }}
                  className="inline-flex items-center justify-center gap-2 w-full mt-2 px-5 py-2.5 rounded-full text-[13px] font-semibold text-[#3730A3] dark:text-[#A5B4FC] bg-[#EEF2FF] dark:bg-[#312E81]/40 border border-[#C7D2FE] dark:border-[#4338CA]/40 hover:bg-[#E0E7FF] dark:hover:bg-[#312E81]/60 transition no-underline"
                >
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 12a9 9 0 1 1-3-6.7" />
                    <path d="M21 3v6h-6" />
                  </svg>
                  更新
                </a>
              )}

              {/* 卸载按钮 */}
              <a
                href={buildSkillProtocolUrl("uninstall", name)}
                onClick={(e) => {
                  if (!confirm(`确认卸载 ${name} 吗?`)) {
                    e.preventDefault();
                    return;
                  }
                  setInstalled(false);
                  setSkill((s) => s ? { ...s, install_count: Math.max(0, s.install_count - 1) } : s);
                  if (user) startPollingForUninstall();
                }}
                className="inline-flex items-center justify-center gap-2 w-full mt-2 px-5 py-2.5 rounded-full text-[13px] font-medium border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 transition no-underline"
              >
                卸载
              </a>

              {/* 部署状态反馈 banner */}
              {deployStatus.kind === "polling" && (
                <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-indigo-300 bg-indigo-50 dark:bg-indigo-900/20 dark:border-indigo-700 px-3 py-2 text-[12px] text-indigo-900 dark:text-indigo-200">
                  <div className="flex items-center gap-2">
                    <span className="inline-block w-2.5 h-2.5 rounded-full border-2 border-indigo-500 border-t-transparent animate-spin" />
                    <span>等待 hctctl 上报... {deployStatus.elapsed}s/30s</span>
                  </div>
                  <button onClick={() => setDeployStatus({ kind: "idle" })} className="text-[10.5px] text-indigo-700 hover:underline">取消</button>
                </div>
              )}
              {deployStatus.kind === "success" && (
                <div className="mt-3 flex items-start justify-between gap-2 rounded-lg border border-emerald-300 bg-emerald-50 dark:bg-emerald-900/20 dark:border-emerald-700 px-3 py-2 text-[12px] text-emerald-900 dark:text-emerald-200">
                  <div><strong>✓ 安装成功</strong></div>
                  <button onClick={() => setDeployStatus({ kind: "idle" })} className="text-[10.5px] text-emerald-700 hover:underline">×</button>
                </div>
              )}
              {deployStatus.kind === "update-success" && (
                <div className="mt-3 flex items-start justify-between gap-2 rounded-lg border border-indigo-300 bg-indigo-50 dark:bg-indigo-900/20 dark:border-indigo-700 px-3 py-2 text-[12px] text-indigo-900 dark:text-indigo-200">
                  <div><strong>✓ 已更新到最新版</strong></div>
                  <button onClick={() => setDeployStatus({ kind: "idle" })} className="text-[10.5px] text-indigo-700 hover:underline">×</button>
                </div>
              )}
              {deployStatus.kind === "uninstall-success" && (
                <div className="mt-3 flex items-start justify-between gap-2 rounded-lg border border-emerald-300 bg-emerald-50 dark:bg-emerald-900/20 dark:border-emerald-700 px-3 py-2 text-[12px] text-emerald-900 dark:text-emerald-200">
                  <div><strong>✓ 卸载成功</strong></div>
                  <button onClick={() => setDeployStatus({ kind: "idle" })} className="text-[10.5px] text-emerald-700 hover:underline">×</button>
                </div>
              )}
              {(deployStatus.kind === "timeout" || deployStatus.kind === "uninstall-timeout") && (
                <div className="mt-3 flex items-start justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-900/20 dark:border-amber-700 px-3 py-2 text-[12px] text-amber-900 dark:text-amber-200">
                  <div>
                    <strong>⚠ 未收到 hctctl 上报</strong>
                    <div className="mt-0.5 text-[11px] text-amber-700 dark:text-amber-300">
                      请确认 hctctl 已安装并响应了协议链接,或改用下方命令行兜底方式。
                    </div>
                  </div>
                  <button onClick={() => setDeployStatus({ kind: "idle" })} className="text-[10.5px] text-amber-700 hover:underline">×</button>
                </div>
              )}

              {/* CLI fallback */}
              <div className="mt-5 pt-4 border-t border-[var(--divider)]">
                <div className="text-[11px] font-medium text-[var(--text-2)] mb-2">
                  命令行兜底 · Win / macOS / Linux 均可用
                </div>
                <div className="mb-2">
                  <div className="text-[10px] font-semibold tracking-wider uppercase text-[var(--text-3)] mb-1">安装</div>
                  <CodeBlock code={`hctctl skill add ${name}`} language="bash" />
                </div>
                <div className="mb-2">
                  <div className="text-[10px] font-semibold tracking-wider uppercase text-[var(--text-3)] mb-1">更新到最新版</div>
                  <CodeBlock code={`hctctl skill update ${name}`} language="bash" />
                </div>
                <div>
                  <div className="text-[10px] font-semibold tracking-wider uppercase text-[var(--text-3)] mb-1">卸载</div>
                  <CodeBlock code={`hctctl skill remove ${name}`} language="bash" />
                </div>
              </div>

              {/* 下载 zip */}
              <a
                href={`/api/skills/${name}/download`}
                className="flex items-center justify-center gap-2 w-full px-3 py-2 mt-4 rounded-full text-[12px] font-medium border border-[var(--border)] text-[var(--text-2)] hover:bg-[var(--bg-muted)] no-underline"
              >
                <svg width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>
                下载 .zip 包
              </a>

            </div>

            {/* 元信息卡 — 作者/来源/部门/分类/安装数 */}
            <div className="bg-[var(--bg-surface)] rounded-2xl p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_12px_32px_-12px_rgba(0,0,0,0.10),0_0_0_1px_rgba(0,0,0,0.04)]">
              <dl className="space-y-2.5 text-[12.5px]">
                {skill.author_name && (
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-[var(--text-3)]">作者</dt>
                    <dd className="text-[var(--text-0)] font-medium truncate">@{skill.author_name}</dd>
                  </div>
                )}
                {skill.source === "third_party" && (
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-[var(--text-3)]">来源</dt>
                    <dd>
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300 font-medium">
                        第三方
                      </span>
                    </dd>
                  </div>
                )}
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-[var(--text-3)]">部门</dt>
                  <dd className="min-w-0"><OwnerDeptBadge visibleDeptIds={skill.visible_dept_ids} /></dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-[var(--text-3)]">分类</dt>
                  <dd>
                    <CategoryBadge
                      value={
                        skill.category ??
                        (skill.tags || []).find((t) =>
                          (RESOURCE_CATEGORIES as readonly string[]).includes(t)
                        ) ?? null
                      }
                    />
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-[var(--text-3)]">安装数</dt>
                  <dd className="text-[var(--text-0)] font-semibold">{skill.install_count.toLocaleString()}</dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-[var(--text-3)]">文件数</dt>
                  <dd className="text-[var(--text-1)]">{(() => {
                    if (!skill?.files_json) return '1 个文件';
                    try { return `${Object.keys(JSON.parse(skill.files_json)).length} 个文件`; }
                    catch { return '1 个文件'; }
                  })()}</dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-[var(--text-3)]">
                    {skill.source === "third_party" ? "源仓库" : "仓库"}
                  </dt>
                  <dd className="min-w-0 truncate">
                    <a
                      href={skill.source === "third_party" && skill.github_owner
                        ? `https://github.com/${skill.github_owner}/${skill.github_repo_name}`
                        : `https://github.com/${GITHUB_REPO}/tree/${GITHUB_BRANCH}/skills/${skill.name}`
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      title={skill.source === "third_party" ? `${skill.github_owner}/${skill.github_repo_name}` : GITHUB_REPO}
                      className="inline-flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400 hover:underline"
                    >
                      <svg className="w-3.5 h-3.5 flex-shrink-0" viewBox="0 0 24 24" fill="currentColor"><path d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z"/></svg>
                      {skill.source === "third_party" && skill.github_repo_name
                        ? `${skill.github_repo_name} ↗`
                        : `${GITHUB_REPO.split("/")[1]} ↗`
                      }
                    </a>
                  </dd>
                </div>
                {skill.tags.length > 0 && (
                  <div className="flex items-start justify-between gap-3 pt-1">
                    <dt className="text-[var(--text-3)] pt-0.5 shrink-0">标签</dt>
                    <dd className="flex flex-wrap gap-1 justify-end">
                      {skill.tags.map((tag) => (
                        <Badge key={tag}>{tag}</Badge>
                      ))}
                    </dd>
                  </div>
                )}
              </dl>
            </div>

            {/* Version history card — 只在有数据时展示;空数组就不挂占位 */}
            {versions.length > 0 && (
              <div className="bg-[var(--bg-surface)] rounded-2xl p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_12px_32px_-12px_rgba(0,0,0,0.10),0_0_0_1px_rgba(0,0,0,0.04)]">
                <div className="flex items-center justify-between mb-3">
                  <p className="text-xs text-[var(--text-3)] font-medium">版本更新记录</p>
                  <span className="text-[11px] text-[var(--text-3)]">{versions.length} 个版本</span>
                </div>
                <ul className="space-y-3">
                  {(showAllVersions ? versions : versions.slice(0, 5)).map((v, idx) => (
                    <li
                      key={`${v.version}-${idx}`}
                      className="border-l-2 border-[var(--border)] pl-3"
                    >
                      <div className="flex items-baseline justify-between gap-2 mb-0.5">
                        <span className="text-sm font-mono font-semibold text-[var(--text-0)]">
                          v{v.version}
                          {v.is_current && (
                            <span className="ml-1.5 text-[10px] font-medium px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 align-middle">
                              当前
                            </span>
                          )}
                          {v.is_yanked && (
                            <span className="ml-1.5 text-[10px] font-medium px-1.5 py-0.5 rounded bg-red-50 dark:bg-red-900/30 text-red-700 dark:text-red-300 align-middle">
                              已撤回
                            </span>
                          )}
                        </span>
                        <span className="text-[11px] text-[var(--text-3)] flex-shrink-0">
                          {v.created_at ? new Date(v.created_at).toLocaleDateString("zh-CN") : ""}
                        </span>
                      </div>
                      {v.changelog && (
                        <p className="text-[13px] text-[var(--text-2)] leading-snug mb-1 whitespace-pre-wrap break-words">
                          {v.changelog}
                        </p>
                      )}
                      <div className="flex items-center gap-2 text-[11px] text-[var(--text-3)]">
                        {v.author_name && <span>{v.author_name}</span>}
                        {v.commit_url ? (
                          <a
                            href={v.commit_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={v.git_commit_sha || ""}
                            className="font-mono text-indigo-600 dark:text-indigo-400 hover:underline"
                          >
                            {v.git_commit_sha?.slice(0, 7)} ↗
                          </a>
                        ) : (
                          <span className="font-mono text-[var(--text-3)]" title="GitHub 同步未启用,无 commit 记录">—</span>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
                {versions.length > 5 && (
                  <button
                    onClick={() => setShowAllVersions((v) => !v)}
                    className="mt-3 text-xs text-[var(--accent)] hover:underline"
                  >
                    {showAllVersions ? "收起" : `展开全部 ${versions.length} 个版本 →`}
                  </button>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

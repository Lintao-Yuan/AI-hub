"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { getCliBootstrap } from "@/lib/cliBootstrap";
import { CommentSection } from "@/components/comments/CommentSection";
import { MarkdownRenderer } from "@/components/ui/MarkdownRenderer";
import { copyToClipboard, buildShareUrl } from "@/lib/share";
import { useToast } from "@/components/ui/Toast";
import type { Plugin } from "@/lib/types";
import { CategoryBadge } from "@/components/ui/CategoryBadge";
import { OwnerDeptBadge } from "@/components/ui/OwnerDeptBadge";
import { Breadcrumbs } from "@/components/ui/Breadcrumbs";

const ALL_CLIENTS = [
  { id: "claude-code", label: "Claude Code", supported: true, hint: "" },
  { id: "codex", label: "Codex", supported: false, hint: "" },
];

function base64urlEncode(s: string): string {
  return Buffer.from(s, "utf-8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function buildInstallPayload(plugin: Plugin, clients: string[]): string {
  const obj = {
    name: plugin.name,
    clients,
    upstream_marketplace_name: plugin.spec.upstream_marketplace_name,
    upstream_marketplace_source: plugin.spec.upstream_marketplace_source,
    source_repo: plugin.spec.source_repo,
    source_path: plugin.spec.source_path,
    git_sha: plugin.spec.git_sha,
    bootstrap: getCliBootstrap(),
  };
  return base64urlEncode(JSON.stringify(obj));
}

function buildUninstallPayload(plugin: Plugin, clients: string[]): string {
  return base64urlEncode(
    JSON.stringify({
      name: plugin.name,
      clients,
      type: "plugin",
      upstream_marketplace_name: plugin.spec.upstream_marketplace_name,
      upstream_marketplace_source: plugin.spec.upstream_marketplace_source,
      bootstrap: getCliBootstrap(),
    }),
  );
}

function buildHctctlCli(plugin: Plugin, clients: string[]): string {
  if (clients.length === 0) return `# Pick at least one IDE above.`;
  return `hctctl plugin install ${plugin.name} --client ${clients.join(",")}`;
}

function buildHctctlUninstallCli(plugin: Plugin, clients: string[]): string {
  if (clients.length === 0) return `# Pick at least one IDE above.`;
  return `hctctl plugin uninstall ${plugin.name} --client ${clients.join(",")}`;
}

function buildNativeCli(plugin: Plugin, clients: string[]): string {
  const lines: string[] = [];
  const upstreamName = plugin.spec.upstream_marketplace_name;
  const upstreamSource = plugin.spec.upstream_marketplace_source;
  if (clients.includes("claude-code")) {
    lines.push(`# Claude Code`);
    if (upstreamName && upstreamSource) {
      lines.push(`claude plugin marketplace add ${upstreamSource}`);
      lines.push(`claude plugin install ${plugin.name}@${upstreamName}`);
    } else {
      lines.push(`# (该 plugin 缺少上游 marketplace,请联系管理员重新同步)`);
    }
  }
  if (clients.includes("codex")) {
    if (lines.length) lines.push("");
    lines.push(`# Codex CLI`);
    if (plugin.spec.source_repo) {
      lines.push(`codex plugin add https://github.com/${plugin.spec.source_repo}.git${plugin.spec.git_sha ? `#${plugin.spec.git_sha}` : ""}`);
    } else {
      lines.push(`# (Codex 需要 source_repo,该 plugin 没有)`);
    }
  }
  return lines.join("\n") || `# Pick at least one IDE above.`;
}

function buildNativeUninstallCli(plugin: Plugin, clients: string[]): string {
  const lines: string[] = [];
  const upstreamName = plugin.spec.upstream_marketplace_name;
  if (clients.includes("claude-code")) {
    if (upstreamName) {
      lines.push(`claude plugin uninstall ${plugin.name}@${upstreamName}`);
    } else {
      lines.push(`# (该 plugin 缺少上游 marketplace 信息)`);
    }
  }
  if (clients.includes("codex")) {
    lines.push(`codex plugin remove ${plugin.name}`);
  }
  return lines.join("\n") || `# Pick at least one IDE above.`;
}

export default function PluginDetailPage() {
  const params = useParams();
  const name = params.name as string;
  const { user } = useAuth();
  const { showToast } = useToast();

  const [plugin, setPlugin] = useState<Plugin | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [starred, setStarred] = useState(false);

  const [selectedClients, setSelectedClients] = useState<string[]>(["claude-code"]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  // deployment polling state
  const [deployStatus, setDeployStatus] = useState<
    | { kind: "idle" }
    | { kind: "polling"; baseline: number; elapsed: number }
    | { kind: "success"; client: string }
    | { kind: "timeout" }
    | { kind: "uninstall-success" }
    | { kind: "uninstall-timeout" }
  >({ kind: "idle" });

  useEffect(() => {
    (async () => {
      try {
        const data = await api.get<Plugin>(`/api/plugin/${name}`);
        setPlugin(data);
      } catch (e: any) {
        setError(e.message);
      } finally {
        setLoading(false);
      }
    })();
  }, [name]);

  if (loading)
    return <main className="max-w-5xl mx-auto p-8 text-[var(--text-3)]">加载中...</main>;
  if (error || !plugin)
    return <main className="max-w-5xl mx-auto p-8 text-red-500">{error || "Plugin 不存在"}</main>;

  const hctctlInstall = buildHctctlCli(plugin, selectedClients);
  const hctctlUninstall = buildHctctlUninstallCli(plugin, selectedClients);
  const nativeInstall = buildNativeCli(plugin, selectedClients);
  const nativeUninstall = buildNativeUninstallCli(plugin, selectedClients);
  const installUrl = `hctctl://install?type=plugin&payload=${buildInstallPayload(plugin, selectedClients)}`;
  const uninstallUrl = `hctctl://uninstall?type=plugin&payload=${buildUninstallPayload(plugin, selectedClients)}`;
  const canDeploy = selectedClients.length > 0;
  const canUndeploy = canDeploy;

  const components = plugin.spec.bundled_components || [];
  const groupedComponents: Record<string, typeof components> = {};
  for (const c of components) {
    if (!groupedComponents[c.kind]) groupedComponents[c.kind] = [];
    groupedComponents[c.kind].push(c);
  }

  const copyText = async (text: string, key: string) => {
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((k) => (k === key ? null : k)), 2000);
    }
  };

  const handleStar = async () => {
    if (!user) {
      showToast("请先登录后再收藏", "info");
      return;
    }
    const prev = starred;
    setStarred(!prev);
    try {
      if (prev) {
        await api.delete(`/api/plugin/${name}/star`);
        showToast("已取消收藏", "info");
      } else {
        await api.post(`/api/plugin/${name}/star`);
        showToast("已收藏", "success");
      }
    } catch (e) {
      setStarred(prev);
      showToast(e instanceof Error ? e.message : "操作失败", "error");
    }
  };

  const handleShare = async () => {
    const ok = await copyToClipboard(buildShareUrl("plugin", name));
    showToast(ok ? "已复制分享链接" : "复制失败,请手动复制", ok ? "success" : "error");
  };

  const sha = plugin.spec.git_sha;
  const shaShort = sha ? sha.slice(0, 8) : null;
  const shaPlaceholder = sha === "0".repeat(40);

  const startPollingForInstall = () => {
    const baseline = plugin.install_count;
    setDeployStatus({ kind: "polling", baseline, elapsed: 0 });
    const start = Date.now();
    const targetClient = selectedClients[0]; // poll for the first selected client
    const timer = setInterval(async () => {
      const elapsed = Math.floor((Date.now() - start) / 1000);
      try {
        // Primary signal: per-user install record (reliable even on re-install).
        const status = await api.get<{ installed: boolean }>(
          `/api/plugin/${name}/me-installed?client=${encodeURIComponent(targetClient)}`,
        );
        if (status.installed) {
          // Refresh plugin to update count display (may or may not have changed).
          try {
            const fresh = await api.get<Plugin>(`/api/plugin/${name}`);
            setPlugin(fresh);
          } catch {
            /* ignore */
          }
          setDeployStatus({ kind: "success", client: selectedClients.join(", ") });
          clearInterval(timer);
          return;
        }
      } catch {
        /* ignore transient errors during poll */
      }
      if (elapsed >= 30) {
        setDeployStatus({ kind: "timeout" });
        clearInterval(timer);
        return;
      }
      setDeployStatus({ kind: "polling", baseline, elapsed });
    }, 2000);
  };

  const startPollingForUninstall = () => {
    const baseline = plugin.install_count;
    setDeployStatus({ kind: "polling", baseline, elapsed: 0 });
    const start = Date.now();
    const targetClient = selectedClients[0];
    const timer = setInterval(async () => {
      const elapsed = Math.floor((Date.now() - start) / 1000);
      try {
        const status = await api.get<{ installed: boolean }>(
          `/api/plugin/${name}/me-installed?client=${encodeURIComponent(targetClient)}`,
        );
        if (!status.installed) {
          try {
            const fresh = await api.get<Plugin>(`/api/plugin/${name}`);
            setPlugin(fresh);
          } catch {
            /* ignore */
          }
          setDeployStatus({ kind: "uninstall-success" });
          clearInterval(timer);
          return;
        }
      } catch {
        /* ignore */
      }
      if (elapsed >= 30) {
        setDeployStatus({ kind: "uninstall-timeout" });
        clearInterval(timer);
        return;
      }
      setDeployStatus({ kind: "polling", baseline, elapsed });
    }, 2000);
  };

  return (
    <main className="max-w-6xl mx-auto px-6 md:px-10 py-10">
      <Breadcrumbs
        items={[
          { label: "首页", href: "/" },
          { label: "Plugins", href: "/plugins" },
          { label: plugin.display_name },
        ]}
      />

      {/* V2 Hero */}
      <header className="flex items-start gap-5 mt-6 mb-10">
        <div
          className="w-14 h-14 rounded-2xl flex items-center justify-center text-[26px] font-bold shrink-0"
          style={{
            background: "linear-gradient(135deg, #8B5CF624, #8B5CF60A)",
            border: "1.5px solid #8B5CF63D",
            color: "#8B5CF6",
          }}
        >
          {plugin.display_name.charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="text-[40px] md:text-[48px] font-bold text-[var(--text-0)] leading-[1.02] tracking-tight">
            {plugin.display_name}
          </h1>
          {plugin.name && (
            <div className="font-mono text-[14px] md:text-[15px] text-[var(--text-3)] mt-1.5">
              {plugin.name}
            </div>
          )}
          {plugin.description && (
            <div className="text-[16px] text-[var(--text-2)] mt-3 max-w-3xl prose prose-sm dark:prose-invert max-w-none">
              <MarkdownRenderer content={plugin.description} />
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
          {/* README */}
          {plugin.spec.note && (
            <div className="rounded-2xl bg-[var(--bg-surface)] p-8 md:p-10 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_12px_32px_-12px_rgba(0,0,0,0.10),0_0_0_1px_rgba(0,0,0,0.04)]">
              <h2 className="text-[20px] font-bold tracking-tight mb-4 text-[var(--text-0)]">README</h2>
              <MarkdownRenderer content={plugin.spec.note} />
            </div>
          )}

          {/* Bundled components */}
          {components.length > 0 && (
            <details className="rounded-2xl bg-[var(--bg-surface)] p-6 group shadow-[0_1px_2px_rgba(0,0,0,0.04),0_12px_32px_-12px_rgba(0,0,0,0.10),0_0_0_1px_rgba(0,0,0,0.04)]" open>
              <summary className="cursor-pointer flex items-center justify-between text-[16px] font-bold text-[var(--text-0)]">
                <span>包含组件 — {components.length} 项</span>
                <svg className="w-4 h-4 group-open:rotate-180 transition" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>
              </summary>
              <div className="mt-5 space-y-4">
                {Object.entries(groupedComponents).map(([kind, list]) => (
                  <div key={kind}>
                    <div className="text-[11px] font-semibold tracking-wider uppercase text-[var(--text-3)] mb-2">
                      {kind} · {list.length}
                    </div>
                    <div className="space-y-1.5">
                      {list.map((c, i) => (
                        <div key={`${kind}-${i}`} className="rounded-lg bg-[var(--bg-muted)] p-3">
                          <code className="text-[13.5px] font-mono font-semibold text-violet-600 dark:text-violet-400">{c.name}</code>
                          {c.description && <p className="text-[12px] text-[var(--text-2)] mt-1">{c.description}</p>}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </details>
          )}

          <CommentSection type="plugin" name={plugin.name} />
        </div>

        {/* ══════════ Sidebar ══════════ */}
        <aside className="min-w-0">
          <div className="lg:sticky lg:top-6 space-y-4">

            {/* 安装卡 */}
            <div className="rounded-2xl bg-[var(--bg-surface)] p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_12px_32px_-12px_rgba(0,0,0,0.10),0_0_0_1px_rgba(0,0,0,0.04)]">

              {/* Clients */}
              <div className="mb-4">
                <div className="text-[12px] font-semibold text-[var(--text-1)] mb-2">目标 Agent</div>
                <div className="space-y-1.5">
                  {ALL_CLIENTS.map((c) => {
                    const checked = selectedClients.includes(c.id);
                    const disabled = !c.supported;
                    return (
                      <label
                        key={c.id}
                        title={c.hint}
                        className={`flex items-center gap-2 px-3 py-2 rounded-lg text-[13px] transition-colors border ${
                          disabled
                            ? "opacity-50 cursor-not-allowed bg-[var(--bg-muted)]/40 border-[var(--border)] text-[var(--text-3)]"
                            : checked
                              ? "bg-[#0F0F0F]/[0.05] border-[#0F0F0F]/20 text-[var(--text-0)] font-medium cursor-pointer"
                              : "bg-[var(--bg-muted)]/40 border-[var(--border)] text-[var(--text-2)] hover:bg-[var(--bg-muted)] cursor-pointer"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={disabled}
                          onChange={(e) => {
                            setSelectedClients((prev) =>
                              e.target.checked ? [...prev, c.id] : prev.filter((x) => x !== c.id)
                            );
                          }}
                          className="accent-[#0F0F0F]"
                        />
                        <span className="flex-1">{c.label}</span>
                        <span className="text-[10.5px] text-[var(--text-3)]">{c.hint}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Win / macOS 段 */}
              <div className="text-[11px] font-medium text-[var(--text-2)] mb-2">
                Win / macOS · 一键安装
              </div>

              {/* 安装按钮 */}
              <a
                href={canDeploy ? installUrl : undefined}
                onClick={(e) => {
                  if (!canDeploy) { e.preventDefault(); return; }
                  startPollingForInstall();
                }}
                className={`inline-flex items-center justify-center gap-2 w-full px-5 py-3 rounded-full text-[14px] font-semibold transition no-underline ${
                  canDeploy
                    ? "bg-[#0F0F0F] text-[#FAF6F0] shadow-[0_1px_2px_rgba(0,0,0,0.1),0_12px_32px_-8px_rgba(0,0,0,0.35)] hover:shadow-[0_1px_2px_rgba(0,0,0,0.1),0_16px_40px_-8px_rgba(0,0,0,0.45)] hover:-translate-y-0.5"
                    : "bg-[#0F0F0F]/30 text-white/70 cursor-not-allowed"
                }`}
              >
                安装
              </a>

              <a
                href={canUndeploy ? uninstallUrl : undefined}
                onClick={(e) => {
                  if (!canUndeploy) { e.preventDefault(); return; }
                  if (!confirm(`确认从 ${selectedClients.join(", ")} 中卸载 ${plugin.name} 吗?`)) {
                    e.preventDefault(); return;
                  }
                  startPollingForUninstall();
                }}
                className={`inline-flex items-center justify-center gap-2 w-full mt-2 px-5 py-2.5 rounded-full text-[13px] font-medium border transition no-underline ${
                  canUndeploy
                    ? "border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20"
                    : "border-red-200/50 text-red-400/60 cursor-not-allowed"
                }`}
              >
                卸载
              </a>

              {!user && (
                <p className="text-[11.5px] text-[var(--text-3)] text-center mt-2">登录后才能上报安装</p>
              )}

              {/* Deployment status banner — 紧贴按钮显示 */}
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
                  <div>
                    <strong>✓ 部署成功</strong> → {deployStatus.client}
                  </div>
                  <button onClick={() => setDeployStatus({ kind: "idle" })} className="text-[10.5px] text-emerald-700 hover:underline">×</button>
                </div>
              )}
              {deployStatus.kind === "uninstall-success" && (
                <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-emerald-300 bg-emerald-50 dark:bg-emerald-900/20 dark:border-emerald-700 px-3 py-2 text-[12px] text-emerald-900 dark:text-emerald-200">
                  <div><strong>✓ 卸载成功</strong></div>
                  <button onClick={() => setDeployStatus({ kind: "idle" })} className="text-[10.5px] text-emerald-700 hover:underline">×</button>
                </div>
              )}
              {(deployStatus.kind === "timeout" || deployStatus.kind === "uninstall-timeout") && (
                <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-900/20 dark:border-amber-700 px-3 py-2 text-[12px] text-amber-900 dark:text-amber-200">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <strong>⚠ 30s 内未收到上报</strong>
                    <button onClick={() => setDeployStatus({ kind: "idle" })} className="text-[10.5px] text-amber-700 hover:underline">我知道了</button>
                  </div>
                  <ul className="list-disc pl-4 mt-1 space-y-0.5 text-[11px]">
                    <li>本机没装 hctctl — <code>npm i -g hctctl</code></li>
                    <li>装了但失败 — 看 <code>~/.hctctl/handle.log</code></li>
                  </ul>
                </div>
              )}

              {/* Linux 段 */}
              <div className="mt-5 pt-4 border-t border-[var(--divider)]">
                <div className="text-[11px] font-medium text-[var(--text-2)] mb-2">
                  Linux · 复制命令到终端
                </div>
                <div className="text-[10px] font-semibold tracking-wider uppercase text-[var(--text-3)] mb-1">安装</div>
                <div className="relative">
                  <pre className="bg-[var(--bg-muted)] rounded-lg p-3 pr-16 text-[12px] font-mono whitespace-pre-wrap break-all text-[var(--text-1)]">{hctctlInstall}</pre>
                  <button
                    onClick={() => copyText(hctctlInstall, "hctctl-install")}
                    className="absolute top-2 right-2 px-2 py-0.5 rounded-md text-[10.5px] font-medium bg-[var(--bg-surface)] border border-[var(--border)] hover:bg-[var(--bg-hover)]"
                  >
                    {copiedKey === "hctctl-install" ? "✓" : "Copy"}
                  </button>
                </div>
                <div className="text-[10px] font-semibold tracking-wider uppercase text-[var(--text-3)] mt-3 mb-1">卸载</div>
                <div className="relative">
                  <pre className="bg-[var(--bg-muted)] rounded-lg p-3 pr-16 text-[12px] font-mono whitespace-pre-wrap break-all text-[var(--text-1)]">{hctctlUninstall}</pre>
                  <button
                    onClick={() => copyText(hctctlUninstall, "hctctl-uninstall")}
                    className="absolute top-2 right-2 px-2 py-0.5 rounded-md text-[10.5px] font-medium bg-[var(--bg-surface)] border border-[var(--border)] hover:bg-[var(--bg-hover)]"
                  >
                    {copiedKey === "hctctl-uninstall" ? "✓" : "Copy"}
                  </button>
                </div>
                <details className="mt-3 group">
                  <summary className="cursor-pointer text-[12px] text-[var(--text-3)] hover:text-[var(--text-1)] inline-flex items-center gap-1">
                    <svg className="w-3 h-3 group-open:rotate-90 transition" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg>
                    Claude Code 原生命令
                  </summary>
                  <div className="mt-2 space-y-2">
                    <div className="relative">
                      <pre className="bg-[var(--bg-muted)] rounded-lg p-3 pr-16 text-[12px] font-mono whitespace-pre-wrap break-all text-[var(--text-1)]">{nativeInstall}</pre>
                      <button
                        onClick={() => copyText(nativeInstall, "native-install")}
                        className="absolute top-2 right-2 px-2 py-0.5 rounded-md text-[10.5px] font-medium bg-[var(--bg-surface)] border border-[var(--border)] hover:bg-[var(--bg-hover)]"
                      >
                        {copiedKey === "native-install" ? "✓" : "Copy"}
                      </button>
                    </div>
                    <div className="relative">
                      <pre className="bg-[var(--bg-muted)] rounded-lg p-3 pr-16 text-[12px] font-mono whitespace-pre-wrap break-all text-[var(--text-1)]">{nativeUninstall}</pre>
                      <button
                        onClick={() => copyText(nativeUninstall, "native-uninstall")}
                        className="absolute top-2 right-2 px-2 py-0.5 rounded-md text-[10.5px] font-medium bg-[var(--bg-surface)] border border-[var(--border)] hover:bg-[var(--bg-hover)]"
                      >
                        {copiedKey === "native-uninstall" ? "✓" : "Copy"}
                      </button>
                    </div>
                  </div>
                </details>
              </div>
            </div>

            {/* 元信息卡 */}
            <div className="bg-[var(--bg-surface)] rounded-2xl p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_12px_32px_-12px_rgba(0,0,0,0.10),0_0_0_1px_rgba(0,0,0,0.04)]">
              <dl className="space-y-2.5 text-[12.5px]">
                {plugin.author_name && (
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-[var(--text-3)]">作者</dt>
                    <dd className="text-[var(--text-0)] font-medium truncate">@{plugin.author_name}</dd>
                  </div>
                )}
                {plugin.source === "third_party" && (
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-[var(--text-3)]">来源</dt>
                    <dd>
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300 font-medium">第三方</span>
                    </dd>
                  </div>
                )}
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-[var(--text-3)]">部门</dt>
                  <dd className="min-w-0"><OwnerDeptBadge visibleDeptIds={plugin.visible_dept_ids} /></dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-[var(--text-3)]">分类</dt>
                  <dd><CategoryBadge value={plugin.spec.category} /></dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-[var(--text-3)]">部署数</dt>
                  <dd className="text-[var(--text-0)] font-semibold">{plugin.install_count.toLocaleString()}</dd>
                </div>
                {plugin.spec.source_repo && (
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-[var(--text-3)]">仓库</dt>
                    <dd className="min-w-0 truncate">
                      <a
                        href={`https://github.com/${plugin.spec.source_repo}${plugin.spec.source_path ? `/tree/${sha}/${plugin.spec.source_path}` : ""}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[var(--accent)] hover:underline"
                      >
                        {plugin.spec.source_repo}
                      </a>
                    </dd>
                  </div>
                )}
                {shaShort && !shaPlaceholder && (
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-[var(--text-3)]">SHA</dt>
                    <dd><code className="text-[11px] font-mono">{shaShort}</code></dd>
                  </div>
                )}
              </dl>
            </div>
          </div>
        </aside>
      </div>
    </main>
  );
}

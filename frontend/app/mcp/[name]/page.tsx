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
import type { Mcp } from "@/lib/types";
import { CategoryBadge } from "@/components/ui/CategoryBadge";
import { OwnerDeptBadge } from "@/components/ui/OwnerDeptBadge";
import { Breadcrumbs } from "@/components/ui/Breadcrumbs";

const ALL_CLIENTS = [
  { id: "claude-code", label: "Claude Code" },
  { id: "codex", label: "Codex" },
];

function base64urlEncode(s: string): string {
  return Buffer.from(s, "utf-8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function buildPayload(mcp: Mcp, clients: string[], envValues: Record<string, string>): string {
  const env: Record<string, string> = {};
  for (const e of mcp.spec.env_required) {
    if (envValues[e.key]) env[e.key] = envValues[e.key];
  }

  // For HTTP MCPs, env values typically need to ride in the URL as query params
  // (e.g. Tavily uses ?tavilyApiKey=xxx). Bake them in here so the CLI just gets
  // a self-contained URL.
  let url = mcp.spec.url ?? undefined;
  if (mcp.spec.server_type !== "stdio" && url && Object.keys(env).length) {
    const u = new URL(url);
    for (const [k, v] of Object.entries(env)) u.searchParams.set(k, v);
    url = u.toString();
  }

  const obj = {
    name: mcp.name,
    clients,
    spec: {
      type: mcp.spec.server_type,
      command: mcp.spec.command ?? undefined,
      args: mcp.spec.args.length ? mcp.spec.args : undefined,
      // stdio 模式才透传 env(命令行子进程读 process.env);http 模式 env 已并入 url
      env: mcp.spec.server_type === "stdio" && Object.keys(env).length ? env : undefined,
      url,
      scope: "user",
    },
    bootstrap: getCliBootstrap(),
  };
  return base64urlEncode(JSON.stringify(obj));
}

function buildUninstallPayload(mcp: Mcp, clients: string[]): string {
  return base64urlEncode(JSON.stringify({ name: mcp.name, clients, bootstrap: getCliBootstrap() }));
}

function shQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

function buildEquivalentCli(mcp: Mcp, clients: string[], envValues: Record<string, string>): string {
  const parts = [`hctctl mcp install ${mcp.name}`];
  parts.push(`--client ${shQuote(clients.join(","))}`);
  if (mcp.spec.server_type === "stdio") {
    if (mcp.spec.command) parts.push(`--command ${shQuote(mcp.spec.command)}`);
    for (const e of mcp.spec.env_required) {
      const v = envValues[e.key] || (e.required ? "<在这里填值>" : "");
      if (v) parts.push(`--env ${shQuote(`${e.key}=${v}`)}`);
    }
    if (mcp.spec.args.length) {
      const expandedArgs = mcp.spec.args.map((arg) => {
        let out = arg;
        for (const e of mcp.spec.env_required) {
          const v = envValues[e.key] || (e.required ? `<在这里填值>` : "");
          if (!v) continue;
          out = out.replaceAll(`\${${e.key}}`, v).replaceAll(`$${e.key}`, v);
        }
        return out;
      });
      parts.push(`--args ${shQuote(expandedArgs.join(","))}`);
    }
  } else {
    // HTTP: env baked into URL as query params
    // 已填值 → 正常 URL 编码;未填的必填 → ASCII 占位符 <FILL_KEY>,不走 URL 编码,
    // 终端里一眼能看出要改哪里。整体 url 用双引号包,防 shell 解析 < > & ?
    let url = mcp.spec.url || "";
    const placeholderPairs: string[] = [];
    if (url) {
      try {
        const u = new URL(url);
        for (const e of mcp.spec.env_required) {
          if (envValues[e.key]) {
            u.searchParams.set(e.key, envValues[e.key]);
          } else if (e.required) {
            placeholderPairs.push(`${e.key}=<FILL_${e.key}>`);
          }
        }
        url = u.toString();
        if (placeholderPairs.length) {
          url += (url.includes("?") ? "&" : "?") + placeholderPairs.join("&");
        }
      } catch {}
    }
    parts.push(`--http --url "${url}"`);
  }
  return parts.join(" ");
}

function buildUninstallCli(mcp: Mcp, clients: string[]): string {
  return `hctctl mcp uninstall ${mcp.name} --client ${shQuote(clients.join(","))}`;
}

export default function McpDetailPage() {
  const params = useParams();
  const name = params.name as string;
  const { user } = useAuth();
  const { showToast } = useToast();

  const [mcp, setMcp] = useState<Mcp | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [starred, setStarred] = useState(false);

  // Deploy form state
  const [selectedClients, setSelectedClients] = useState<string[]>(["claude-code"]);
  const [envValues, setEnvValues] = useState<Record<string, string>>({});
  const [visibleKeys, setVisibleKeys] = useState<Record<string, boolean>>({});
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
        const data = await api.get<Mcp>(`/api/mcp/${name}`);
        setMcp(data);
      } catch (e: any) {
        setError(e.message);
      } finally {
        setLoading(false);
      }
    })();
  }, [name]);

  if (loading) return <main className="max-w-5xl mx-auto p-8 text-[var(--text-3)]">加载中...</main>;
  if (error || !mcp)
    return <main className="max-w-5xl mx-auto p-8 text-red-500">{error || "MCP 不存在"}</main>;

  const cliCmd = buildEquivalentCli(mcp, selectedClients, envValues);
  const uninstallCli = buildUninstallCli(mcp, selectedClients);
  const protocolUrl = `hctctl://install?type=mcp&payload=${buildPayload(mcp, selectedClients, envValues)}`;
  const uninstallUrl = `hctctl://uninstall?type=mcp&payload=${buildUninstallPayload(mcp, selectedClients)}`;
  const requiredFilled = mcp.spec.env_required
    .filter((e) => e.required)
    .every((e) => envValues[e.key]);
  // B 方案要用:未填的必填 env key 名列表(用于红框 + Linux 命令上方 banner)
  const missingRequiredKeys = mcp.spec.env_required
    .filter((e) => e.required && !envValues[e.key])
    .map((e) => e.key);
  const canDeploy = selectedClients.length > 0 && requiredFilled;
  const canUndeploy = selectedClients.length > 0;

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
        await api.delete(`/api/mcp/${name}/star`);
        showToast("已取消收藏", "info");
      } else {
        await api.post(`/api/mcp/${name}/star`);
        showToast("已收藏", "success");
      }
    } catch (e) {
      setStarred(prev);
      showToast(e instanceof Error ? e.message : "操作失败", "error");
    }
  };

  const handleShare = async () => {
    const ok = await copyToClipboard(buildShareUrl("mcp", name));
    showToast(ok ? "已复制分享链接" : "复制失败,请手动复制", ok ? "success" : "error");
  };

  const startPollingForInstall = () => {
    if (!mcp) return;
    const baseline = mcp.install_count;
    setDeployStatus({ kind: "polling", baseline, elapsed: 0 });
    const start = Date.now();
    const targetClient = selectedClients[0];
    const timer = setInterval(async () => {
      const elapsed = Math.floor((Date.now() - start) / 1000);
      try {
        const status = await api.get<{ installed: boolean }>(
          `/api/mcp/${mcp.name}/me-installed?client=${encodeURIComponent(targetClient)}`,
        );
        if (status.installed) {
          try {
            const fresh = await api.get<Mcp>(`/api/mcp/${mcp.name}`);
            setMcp(fresh);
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
    if (!mcp) return;
    const baseline = mcp.install_count;
    setDeployStatus({ kind: "polling", baseline, elapsed: 0 });
    const start = Date.now();
    const targetClient = selectedClients[0];
    const timer = setInterval(async () => {
      const elapsed = Math.floor((Date.now() - start) / 1000);
      try {
        const status = await api.get<{ installed: boolean }>(
          `/api/mcp/${mcp.name}/me-installed?client=${encodeURIComponent(targetClient)}`,
        );
        if (!status.installed) {
          try {
            const fresh = await api.get<Mcp>(`/api/mcp/${mcp.name}`);
            setMcp(fresh);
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
          { label: "MCP", href: "/mcp" },
          { label: mcp.display_name },
        ]}
      />

      {/* V2 Hero */}
      <header className="flex items-start gap-5 mt-6 mb-10">
        <div
          className="w-14 h-14 rounded-2xl flex items-center justify-center text-[26px] font-bold shrink-0"
          style={{
            background: "linear-gradient(135deg, #10B98124, #10B9810A)",
            border: "1.5px solid #10B9813D",
            color: "#10B981",
          }}
        >
          {mcp.display_name.charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="text-[40px] md:text-[48px] font-bold text-[var(--text-0)] leading-[1.02] tracking-tight">
            {mcp.display_name}
          </h1>
          {mcp.name && (
            <div className="font-mono text-[14px] md:text-[15px] text-[var(--text-3)] mt-1.5">
              {mcp.name}
            </div>
          )}
          {mcp.description && (
            <div className="text-[16px] text-[var(--text-2)] mt-3 max-w-3xl prose prose-sm dark:prose-invert max-w-none">
              <MarkdownRenderer content={mcp.description} />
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
          {/* README / Note */}
          {mcp.spec.note && (
            <div className="rounded-2xl bg-[var(--bg-surface)] p-8 md:p-10 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_12px_32px_-12px_rgba(0,0,0,0.10),0_0_0_1px_rgba(0,0,0,0.04)]">
              <h2 className="text-[20px] font-bold tracking-tight mb-4 text-[var(--text-0)]">README</h2>
              <MarkdownRenderer content={mcp.spec.note} />
            </div>
          )}

          {/* Available Tools */}
          {mcp.spec.available_tools.length > 0 && (
            <div className="rounded-2xl bg-[var(--bg-surface)] p-8 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_12px_32px_-12px_rgba(0,0,0,0.10),0_0_0_1px_rgba(0,0,0,0.04)]">
              <h2 className="text-[18px] font-bold mb-4 text-[var(--text-0)]">Available Tools</h2>
              <div className="space-y-2">
                {mcp.spec.available_tools.map((t) => (
                  <div key={t.name} className="border-l-4 border-emerald-300 pl-3 py-1">
                    <code className="text-sm font-semibold text-emerald-600 dark:text-emerald-400">{t.name}</code>
                    {t.description && <p className="text-[13px] text-[var(--text-2)]">{t.description}</p>}
                  </div>
                ))}
              </div>
            </div>
          )}

          <CommentSection type="mcp" name={mcp.name} />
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
                    return (
                      <label
                        key={c.id}
                        className={`flex items-center gap-2 px-3 py-2 rounded-lg text-[13px] cursor-pointer transition-colors border ${
                          checked
                            ? "bg-[#0F0F0F]/[0.05] border-[#0F0F0F]/20 text-[var(--text-0)] font-medium"
                            : "bg-[var(--bg-muted)]/40 border-[var(--border)] text-[var(--text-2)] hover:bg-[var(--bg-muted)]"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            setSelectedClients((prev) =>
                              e.target.checked ? [...prev, c.id] : prev.filter((x) => x !== c.id)
                            );
                          }}
                          className="accent-[#0F0F0F]"
                        />
                        {c.label}
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Env Vars */}
              {mcp.spec.env_required.length > 0 && (
                <div className="mb-4">
                  <div className="flex items-baseline justify-between mb-2">
                    <div className="text-[12px] font-semibold text-[var(--text-1)]">环境变量</div>
                    <div className="text-[10.5px] text-[var(--text-3)]">带 <span className="text-red-500 font-semibold">✱</span> 必填</div>
                  </div>
                  <div className="space-y-2">
                    {mcp.spec.env_required.map((e) => {
                      const isMissing = e.required && !envValues[e.key];
                      return (
                      <div key={e.key}>
                        <div className="flex items-center justify-between mb-1">
                          <code className="text-[11px] font-mono text-[var(--text-2)]">
                            {e.key}
                            {e.required && <span className="text-red-500 ml-1">*</span>}
                          </code>
                          {e.label && <span className="text-[10.5px] text-[var(--text-3)]">{e.label}</span>}
                        </div>
                        <div className="relative">
                          <input
                            type={visibleKeys[e.key] ? "text" : "password"}
                            value={envValues[e.key] || ""}
                            onChange={(ev) => setEnvValues((prev) => ({ ...prev, [e.key]: ev.target.value }))}
                            placeholder={e.description || ""}
                            className={
                              "w-full px-3 py-2 pr-9 rounded-lg border text-[12.5px] focus:outline-none " +
                              (isMissing
                                ? "border-red-400 bg-red-50/40 dark:bg-red-900/10 focus:border-red-500 ring-1 ring-red-200 dark:ring-red-900/30"
                                : "border-[var(--border)] bg-[var(--bg-muted)]/30 focus:border-[var(--text-3)]")
                            }
                          />
                          <button
                            type="button"
                            onClick={() => setVisibleKeys((prev) => ({ ...prev, [e.key]: !prev[e.key] }))}
                            aria-label={visibleKeys[e.key] ? "隐藏" : "显示"}
                            className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[var(--text-3)] hover:text-[var(--text-1)]"
                          >
                            {visibleKeys[e.key] ? (
                              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
                                <line x1="1" y1="1" x2="23" y2="23" />
                              </svg>
                            ) : (
                              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                                <circle cx="12" cy="12" r="3" />
                              </svg>
                            )}
                          </button>
                        </div>
                      </div>
                      );
                    })}
                  </div>
                  {missingRequiredKeys.length > 0 && (
                    <div className="mt-2 text-[11px] text-amber-700 dark:text-amber-300">
                      还有 {missingRequiredKeys.length} 个必填项未填:
                      <code className="ml-1 font-mono">{missingRequiredKeys.join("、")}</code>
                    </div>
                  )}
                </div>
              )}

              {/* Win / macOS 段 */}
              <div className="text-[11px] font-medium text-[var(--text-2)] mb-2">
                Win / macOS · 一键安装
              </div>

              {/* 安装按钮 */}
              <a
                href={canDeploy ? protocolUrl : undefined}
                onClick={(e) => {
                  if (!canDeploy) { e.preventDefault(); return; }
                  if (user) startPollingForInstall();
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
                  if (!confirm(`确认从 ${selectedClients.join(", ")} 中卸载 ${mcp.name} 吗?`)) {
                    e.preventDefault(); return;
                  }
                  if (user) startPollingForUninstall();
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

              {/* deployment status banner — 紧贴按钮显示 */}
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
                    <li>登录已过期 — <code>hctctl auth login</code></li>
                    <li>看日志 — <code>~/.hctctl/handle.log</code></li>
                  </ul>
                </div>
              )}

              {/* Linux 段 */}
              <div className="mt-5 pt-4 border-t border-[var(--divider)]">
                <div className="text-[11px] font-medium text-[var(--text-2)] mb-2">
                  Linux · 复制命令到终端
                </div>
                {missingRequiredKeys.length > 0 && (
                  <div className="mb-2 px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 dark:bg-amber-900/20 dark:border-amber-800 text-[11.5px] text-amber-800 dark:text-amber-200 flex items-center gap-1.5">
                    <span aria-hidden>⚠</span>
                    <span>
                      必填项未填(<code className="font-mono">{missingRequiredKeys.join("、")}</code>),命令中 <code className="font-mono">&lt;...&gt;</code> 是占位符,请填写环境变量
                    </span>
                  </div>
                )}
                <div className="text-[10px] font-semibold tracking-wider uppercase text-[var(--text-3)] mb-1">安装</div>
                <div className="relative">
                  <pre className="bg-[var(--bg-muted)] rounded-lg p-3 pr-16 text-[12px] font-mono whitespace-pre-wrap break-all text-[var(--text-1)]">{cliCmd}</pre>
                  <button
                    onClick={() => copyText(cliCmd, "install")}
                    className="absolute top-2 right-2 px-2 py-0.5 rounded-md text-[10.5px] font-medium bg-[var(--bg-surface)] border border-[var(--border)] hover:bg-[var(--bg-hover)]"
                  >
                    {copiedKey === "install" ? "✓" : "Copy"}
                  </button>
                </div>
                <div className="text-[10px] font-semibold tracking-wider uppercase text-[var(--text-3)] mt-3 mb-1">卸载</div>
                <div className="relative">
                  <pre className="bg-[var(--bg-muted)] rounded-lg p-3 pr-16 text-[12px] font-mono whitespace-pre-wrap break-all text-[var(--text-1)]">{uninstallCli}</pre>
                  <button
                    onClick={() => copyText(uninstallCli, "uninstall")}
                    className="absolute top-2 right-2 px-2 py-0.5 rounded-md text-[10.5px] font-medium bg-[var(--bg-surface)] border border-[var(--border)] hover:bg-[var(--bg-hover)]"
                  >
                    {copiedKey === "uninstall" ? "✓" : "Copy"}
                  </button>
                </div>
              </div>
            </div>

            {/* 元信息卡 */}
            <div className="bg-[var(--bg-surface)] rounded-2xl p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_12px_32px_-12px_rgba(0,0,0,0.10),0_0_0_1px_rgba(0,0,0,0.04)]">
              <dl className="space-y-2.5 text-[12.5px]">
                {mcp.author_name && (
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-[var(--text-3)]">作者</dt>
                    <dd className="text-[var(--text-0)] font-medium truncate">@{mcp.author_name}</dd>
                  </div>
                )}
                {mcp.source === "third_party" && (
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-[var(--text-3)]">来源</dt>
                    <dd>
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-300 font-medium">第三方</span>
                    </dd>
                  </div>
                )}
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-[var(--text-3)]">部门</dt>
                  <dd className="min-w-0"><OwnerDeptBadge visibleDeptIds={mcp.visible_dept_ids} /></dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-[var(--text-3)]">分类</dt>
                  <dd><CategoryBadge value={(mcp.spec as { category?: string | null }).category} /></dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-[var(--text-3)]">协议</dt>
                  <dd>
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-sky-100 text-sky-700 dark:bg-sky-900/30 dark:text-sky-300 font-medium">
                      {mcp.spec.server_type.toUpperCase()}
                    </span>
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-[var(--text-3)]">部署数</dt>
                  <dd className="text-[var(--text-0)] font-semibold">{mcp.install_count.toLocaleString()}</dd>
                </div>
                {mcp.spec.homepage_url && (
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-[var(--text-3)]">主页</dt>
                    <dd>
                      <a href={mcp.spec.homepage_url} target="_blank" rel="noreferrer" className="text-[var(--accent)] hover:underline">
                        ↗
                      </a>
                    </dd>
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

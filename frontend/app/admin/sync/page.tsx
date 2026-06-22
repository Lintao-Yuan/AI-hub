"use client";

import { useEffect, useState, useMemo } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { AuthGuard } from "@/components/auth/AuthGuard";
import type { SyncResult, SyncLog, PagedResponse } from "@/lib/types";

/* ─── result types ────────────────────────────────────────────────── */

interface GhSyncResult {
  created: number;
  updated: number;
  unchanged: number;
}

interface PluginSyncResult {
  total: number;
  updated: number;
  unchanged: number;
  failed: number;
  skipped: number;
  failures: { name: string; error: string }[];
}

interface McpDoctorResult {
  total: number;
  healthy: number;
  warnings: number;
  failed: number;
  issues: { name: string; problems: string[] }[];
}

/* ─── labels ──────────────────────────────────────────────────────── */

const SYNC_TYPE_LABELS: Record<string, string> = {
  full: "组织(完整)",
  department: "组织(部门)",
  user: "组织(员工)",
  plugin: "Plugin 批量",
  mcp_doctor: "MCP 巡检",
  skill_repo: "Skill 仓库",
};

const TYPE_FILTERS: { value: string; label: string }[] = [
  { value: "", label: "全部" },
  { value: "department,user,full", label: "组织" },
  { value: "skill_repo", label: "Skill" },
  { value: "plugin", label: "Plugin" },
  { value: "mcp_doctor", label: "MCP" },
];

/* ─── component ───────────────────────────────────────────────────── */

export default function AdminSyncPage() {
  useAuth();

  // Org sync
  const [orgSyncing, setOrgSyncing] = useState(false);
  const [orgResult, setOrgResult] = useState<SyncResult | null>(null);
  const [orgError, setOrgError] = useState("");

  // Skill repo sync
  const [skillSyncing, setSkillSyncing] = useState(false);
  const [skillResult, setSkillResult] = useState<GhSyncResult | null>(null);
  const [skillError, setSkillError] = useState("");

  // Plugin batch sync
  const [pluginSyncing, setPluginSyncing] = useState(false);
  const [pluginResult, setPluginResult] = useState<PluginSyncResult | null>(null);
  const [pluginError, setPluginError] = useState("");

  // MCP doctor
  const [mcpSyncing, setMcpSyncing] = useState(false);
  const [mcpResult, setMcpResult] = useState<McpDoctorResult | null>(null);
  const [mcpError, setMcpError] = useState("");

  // Logs
  const [logs, setLogs] = useState<SyncLog[]>([]);
  const [logsLoading, setLogsLoading] = useState(true);
  const [typeFilter, setTypeFilter] = useState("");

  const fetchLogs = () => {
    setLogsLoading(true);
    api
      .get<PagedResponse<SyncLog>>("/api/admin/sync/logs?page_size=50")
      .then((data) => setLogs(data.items))
      .catch(() => setLogs([]))
      .finally(() => setLogsLoading(false));
  };

  useEffect(() => {
    fetchLogs();
  }, []);

  const handleOrg = async () => {
    setOrgSyncing(true); setOrgError(""); setOrgResult(null);
    try {
      const data = await api.post<SyncResult>("/api/admin/sync/feishu");
      setOrgResult(data);
      fetchLogs();
    } catch (err) {
      setOrgError(err instanceof Error ? err.message : "同步失败");
    } finally {
      setOrgSyncing(false);
    }
  };

  const handleSkill = async () => {
    setSkillSyncing(true); setSkillError(""); setSkillResult(null);
    try {
      const data = await api.post<GhSyncResult>("/api/admin/sync/github");
      setSkillResult(data);
      fetchLogs();
    } catch (err) {
      setSkillError(err instanceof Error ? err.message : "GitHub 同步失败");
    } finally {
      setSkillSyncing(false);
    }
  };

  const handlePlugin = async () => {
    setPluginSyncing(true); setPluginError(""); setPluginResult(null);
    try {
      const data = await api.post<PluginSyncResult>("/api/admin/sync/plugin");
      setPluginResult(data);
      fetchLogs();
    } catch (err) {
      setPluginError(err instanceof Error ? err.message : "Plugin 同步失败");
    } finally {
      setPluginSyncing(false);
    }
  };

  const handleMcpDoctor = async () => {
    setMcpSyncing(true); setMcpError(""); setMcpResult(null);
    try {
      const data = await api.post<McpDoctorResult>("/api/admin/sync/mcp-doctor");
      setMcpResult(data);
      fetchLogs();
    } catch (err) {
      setMcpError(err instanceof Error ? err.message : "MCP 巡检失败");
    } finally {
      setMcpSyncing(false);
    }
  };

  const filteredLogs = useMemo(() => {
    if (!typeFilter) return logs;
    const allowed = new Set(typeFilter.split(","));
    return logs.filter((l) => allowed.has(l.sync_type));
  }, [logs, typeFilter]);

  return (
    <AuthGuard requireAdmin>
      <div className="max-w-[1100px] mx-auto px-6 md:px-10 py-10">
        <h1 className="font-display text-[28px] text-[var(--text-0)] mb-1">数据同步</h1>
        <p className="text-[var(--text-2)] text-sm font-light mb-8">
          四类资源各自的同步入口。所有同步日志保留最近 90 天。
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 mb-10">
          {/* 1. 组织(飞书) */}
          <SyncCard
            title="1. 组织同步(飞书)"
            desc="拉飞书通讯录的部门和员工到本地,用于身份认证、部门统计、研发部推荐。"
            buttonLabel="立即同步"
            onClick={handleOrg}
            syncing={orgSyncing}
            error={orgError}
          >
            {orgResult && (
              <div className="grid grid-cols-2 gap-3 mt-3">
                <ResultBox label="部门" total={orgResult.departments.total} created={orgResult.departments.created} updated={orgResult.departments.updated} ok={orgResult.departments.status === "success"} />
                <ResultBox label="用户" total={orgResult.users.total} created={orgResult.users.created} updated={orgResult.users.updated} ok={orgResult.users.status === "success"} />
              </div>
            )}
          </SyncCard>

          {/* 2. Skill */}
          <SyncCard
            title="2. Skill 仓库同步"
            desc="扫 hct-skills GitHub 仓库,以 content-hash 比对差异,新增/更新落库。"
            buttonLabel="同步仓库"
            onClick={handleSkill}
            syncing={skillSyncing}
            error={skillError}
          >
            {skillResult && (
              <div className="grid grid-cols-3 gap-3 mt-3 text-center">
                <Stat label="新增" value={skillResult.created} color="text-emerald-600" />
                <Stat label="更新" value={skillResult.updated} color="text-amber-600" />
                <Stat label="无变化" value={skillResult.unchanged} color="text-[var(--text-2)]" />
              </div>
            )}
          </SyncCard>

          {/* 3. Plugin */}
          <SyncCard
            title="3. Plugin 批量同步"
            desc="对所有已收录 plugin 重拉 marketplace.json + plugin.json,bump SHA 到 HEAD,失败的会被降级为待审核。"
            buttonLabel="批量同步"
            onClick={handlePlugin}
            syncing={pluginSyncing}
            error={pluginError}
          >
            {pluginResult && (
              <>
                <div className="grid grid-cols-4 gap-2 mt-3 text-center">
                  <Stat label="总数" value={pluginResult.total} color="text-[var(--text-1)]" />
                  <Stat label="更新" value={pluginResult.updated} color="text-amber-600" />
                  <Stat label="无变化" value={pluginResult.unchanged} color="text-[var(--text-2)]" />
                  <Stat label="失败" value={pluginResult.failed} color="text-red-600" />
                </div>
                {pluginResult.failures.length > 0 && (
                  <div className="mt-3 p-3 rounded bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 space-y-1">
                    {pluginResult.failures.map((f) => (
                      <div key={f.name}>
                        <code className="font-semibold">{f.name}</code>: {f.error}
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </SyncCard>

          {/* 4. MCP doctor */}
          <SyncCard
            title="4. MCP 健康巡检"
            desc="对所有 MCP 跑静态健康检查:command 是否齐、URL 是否合法、env_required 是否完整。不实际启动 server。"
            buttonLabel="开始巡检"
            onClick={handleMcpDoctor}
            syncing={mcpSyncing}
            error={mcpError}
          >
            {mcpResult && (
              <>
                <div className="grid grid-cols-4 gap-2 mt-3 text-center">
                  <Stat label="总数" value={mcpResult.total} color="text-[var(--text-1)]" />
                  <Stat label="健康" value={mcpResult.healthy} color="text-emerald-600" />
                  <Stat label="警告" value={mcpResult.warnings} color="text-amber-600" />
                  <Stat label="失败" value={mcpResult.failed} color="text-red-600" />
                </div>
                {mcpResult.issues.length > 0 && (
                  <div className="mt-3 p-3 rounded bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300 space-y-1.5">
                    {mcpResult.issues.map((it) => (
                      <div key={it.name}>
                        <code className="font-semibold">{it.name}</code>:
                        <ul className="ml-4 list-disc">
                          {it.problems.map((p, i) => (<li key={i}>{p}</li>))}
                        </ul>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </SyncCard>
        </div>

        {/* Logs */}
        <h2 className="font-display text-[22px] text-[var(--text-0)] mb-1">同步日志</h2>
        <p className="text-[var(--text-2)] text-sm font-light mb-3">
          最近 50 条同步记录(超过 90 天的会在下次同步时自动清理)。
        </p>

        <div className="flex gap-2 mb-4">
          {TYPE_FILTERS.map((f) => (
            <button
              key={f.value || "all"}
              onClick={() => setTypeFilter(f.value)}
              className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                typeFilter === f.value
                  ? "bg-[var(--accent)] text-white"
                  : "bg-[var(--bg-muted)] text-[var(--text-2)] hover:text-[var(--text-0)]"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {logsLoading ? (
          <div className="space-y-3">
            {[...Array(4)].map((_, i) => (
              <div key={i} className="h-12 w-full rounded-lg bg-[var(--bg-muted)] animate-pulse" />
            ))}
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="text-center py-12 border border-dashed border-[var(--border)] rounded-xl text-[var(--text-3)]">
            暂无匹配的同步记录
          </div>
        ) : (
          <div className="border border-[var(--border)] rounded-xl overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-[var(--bg-muted)]">
                  <th className="text-left px-4 py-3 font-medium text-[var(--text-2)]">ID</th>
                  <th className="text-left px-4 py-3 font-medium text-[var(--text-2)]">类型</th>
                  <th className="text-left px-4 py-3 font-medium text-[var(--text-2)]">状态</th>
                  <th className="text-left px-4 py-3 font-medium text-[var(--text-2)]">总数</th>
                  <th className="text-left px-4 py-3 font-medium text-[var(--text-2)]">新增</th>
                  <th className="text-left px-4 py-3 font-medium text-[var(--text-2)]">更新</th>
                  <th className="text-left px-4 py-3 font-medium text-[var(--text-2)]">耗时</th>
                  <th className="text-left px-4 py-3 font-medium text-[var(--text-2)]">时间</th>
                </tr>
              </thead>
              <tbody>
                {filteredLogs.map((log) => {
                  const duration = log.finished_at && log.started_at
                    ? Math.round((new Date(log.finished_at).getTime() - new Date(log.started_at).getTime()) / 1000)
                    : null;
                  return (
                    <tr key={log.id} className="border-t border-[var(--divider)] hover:bg-[var(--bg-hover)] transition-colors">
                      <td className="px-4 py-3 text-[var(--text-3)] font-mono text-xs">{log.id}</td>
                      <td className="px-4 py-3 text-[var(--text-1)]">
                        {SYNC_TYPE_LABELS[log.sync_type] || log.sync_type}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-block px-2 py-0.5 text-xs font-medium rounded-full ${
                          log.status === "success"
                            ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400"
                            : log.status === "running"
                            ? "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400"
                            : log.status === "partial"
                            ? "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400"
                            : "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400"
                        }`}>
                          {log.status === "success" ? "成功"
                            : log.status === "running" ? "运行中"
                            : log.status === "partial" ? "部分成功"
                            : "失败"}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-[var(--text-2)]">{log.total_count}</td>
                      <td className="px-4 py-3 text-emerald-600 dark:text-emerald-400">{log.created_count}</td>
                      <td className="px-4 py-3 text-amber-600 dark:text-amber-400">{log.updated_count}</td>
                      <td className="px-4 py-3 text-[var(--text-2)]">{duration !== null ? `${duration}s` : "—"}</td>
                      <td className="px-4 py-3 text-[var(--text-3)] text-xs">{new Date(log.started_at).toLocaleString("zh-CN")}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AuthGuard>
  );
}

/* ─── small helpers ───────────────────────────────────────────────── */

function SyncCard({
  title, desc, buttonLabel, onClick, syncing, error, children,
}: {
  title: string;
  desc: string;
  buttonLabel: string;
  onClick: () => void;
  syncing: boolean;
  error: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="p-5 border border-[var(--border)] rounded-xl bg-[var(--bg-page)]">
      <h3 className="text-base font-semibold text-[var(--text-0)] mb-1">{title}</h3>
      <p className="text-[13px] text-[var(--text-2)] font-light mb-4 min-h-[2.5em]">{desc}</p>
      <button
        onClick={onClick}
        disabled={syncing}
        className="inline-flex items-center px-4 py-2 text-sm font-medium rounded-lg bg-[var(--accent)] text-white hover:opacity-90 disabled:opacity-60 disabled:cursor-not-allowed transition-opacity"
      >
        {syncing ? (
          <>
            <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin mr-2" />
            进行中...
          </>
        ) : buttonLabel}
      </button>
      {error && (
        <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-400 text-xs px-3 py-2 rounded-lg mt-3">
          {error}
        </div>
      )}
      {children}
    </div>
  );
}

function ResultBox({
  label, total, created, updated, ok,
}: { label: string; total: number; created: number; updated: number; ok: boolean }) {
  return (
    <div className="p-3 rounded-lg border border-[var(--border)] bg-[var(--bg-surface)]">
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs font-semibold text-[var(--text-1)]">{label}</span>
        <span className={`px-1.5 py-0.5 text-[10px] rounded-full ${
          ok ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400"
             : "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400"
        }`}>{ok ? "成功" : "失败"}</span>
      </div>
      <div className="grid grid-cols-3 text-center text-xs">
        <div><div className="text-base font-semibold text-[var(--text-0)]">{total}</div><div className="text-[10px] text-[var(--text-3)]">总计</div></div>
        <div><div className="text-base font-semibold text-emerald-600">{created}</div><div className="text-[10px] text-[var(--text-3)]">新增</div></div>
        <div><div className="text-base font-semibold text-amber-600">{updated}</div><div className="text-[10px] text-[var(--text-3)]">更新</div></div>
      </div>
    </div>
  );
}

function Stat({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div>
      <div className={`text-xl font-semibold ${color}`}>{value}</div>
      <div className="text-[10px] text-[var(--text-3)] uppercase tracking-wider">{label}</div>
    </div>
  );
}

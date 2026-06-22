"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { api } from "@/lib/api";
import { ResourceAdminTabs } from "@/components/admin/ResourceAdminTabs";
import type { Mcp, McpListResponse } from "@/lib/types";

const STATUS_FILTERS: { key: string; label: string }[] = [
  { key: "all", label: "全部" },
  { key: "pending_review", label: "待审核" },
  { key: "published", label: "已发布" },
  { key: "draft", label: "草稿" },
  { key: "rejected", label: "已拒绝" },
];

const STATUS_LABELS: Record<string, string> = {
  published: "已发布",
  draft: "草稿",
  pending_review: "待审核",
  rejected: "已拒绝",
};
const STATUS_COLORS: Record<string, string> = {
  published: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400",
  draft: "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400",
  pending_review: "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400",
  rejected: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
};

export default function AdminMcpListPage() {
  const params = useSearchParams();
  const [items, setItems] = useState<Mcp[]>([]);
  const [loading, setLoading] = useState(true);
  const [total, setTotal] = useState(0);
  const [statusFilter, setStatusFilter] = useState("all");
  const [actionLoading, setActionLoading] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3000);
  };

  useEffect(() => {
    if (params.get("created") === "1") {
      showToast("已创建,默认进入待审核 — 点列表里的「通过」即可上架");
      // jump to pending_review tab
      setStatusFilter("pending_review");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const load = async () => {
    setLoading(true);
    try {
      const data = await api.get<McpListResponse>(`/api/mcp?page_size=100&status=all&view=all`);
      setItems(data.items);
      setTotal(data.total);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const remove = async (mcp: Mcp) => {
    if (!confirm(`确定删除 MCP "${mcp.display_name}" (${mcp.name})?`)) return;
    try {
      await api.delete(`/api/admin/mcp/${mcp.id}`);
      await load();
    } catch (e: any) {
      alert(`删除失败: ${e.message}`);
    }
  };

  const updateStatus = async (mcp: Mcp, status: string, reviewComment?: string, confirmMsg?: string) => {
    if (confirmMsg && !confirm(confirmMsg)) return;
    setActionLoading(mcp.id);
    try {
      const body: Record<string, unknown> = { status };
      if (reviewComment !== undefined) body.review_comment = reviewComment;
      await api.patch(`/api/admin/mcp/${mcp.id}`, body);
      showToast(`操作成功`);
      await load();
    } catch (e: any) {
      alert(`操作失败: ${e.message}`);
    } finally {
      setActionLoading(null);
    }
  };

  const handleReject = (mcp: Mcp) => {
    const reason = window.prompt("请输入拒绝原因:");
    if (reason === null) return;
    if (!reason.trim()) {
      alert("拒绝原因不能为空");
      return;
    }
    void updateStatus(mcp, "rejected", reason.trim());
  };

  const renderActions = (m: Mcp) => {
    const busy = actionLoading === m.id;
    if (m.status === "pending_review") {
      return (
        <div className="flex items-center gap-2 justify-end">
          <button
            disabled={busy}
            onClick={() => updateStatus(m, "published")}
            className="px-2.5 py-1 text-xs font-medium rounded-md bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            通过
          </button>
          <button
            disabled={busy}
            onClick={() => handleReject(m)}
            className="px-2.5 py-1 text-xs font-medium rounded-md bg-red-600 text-white hover:bg-red-700 disabled:opacity-50"
          >
            拒绝
          </button>
        </div>
      );
    }
    if (m.status === "published") {
      return (
        <button
          disabled={busy}
          onClick={() => updateStatus(m, "draft", undefined, `确定下架 ${m.display_name} 吗?`)}
          className="px-2.5 py-1 text-xs font-medium rounded-md border border-[var(--border)] text-[var(--text-2)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
        >
          {busy ? "..." : "下架"}
        </button>
      );
    }
    if (m.status === "draft" || m.status === "rejected") {
      return (
        <button
          disabled={busy}
          onClick={() => updateStatus(m, "published")}
          className="px-2.5 py-1 text-xs font-medium rounded-md bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          {busy ? "..." : "上架"}
        </button>
      );
    }
    return <span className="text-[var(--text-3)] text-xs">—</span>;
  };

  const filtered =
    statusFilter === "all" ? items : items.filter((m) => m.status === statusFilter);

  return (
    <div>
      {toast && (
        <div className="fixed top-4 right-4 z-50 px-4 py-2.5 rounded-lg bg-emerald-600 text-white text-sm font-medium shadow-lg">
          {toast}
        </div>
      )}
      <ResourceAdminTabs
        title="MCP"
        description={`管理 Model Context Protocol servers,共 ${total} 个。`}
        tabs={[
          { href: "/admin/mcp", label: "列表 / 审核" },
          { href: "/admin/mcp/analytics", label: "分析" },
        ]}
        rightSlot={
          <Link
            href="/admin/mcp/new"
            className="px-4 py-2 rounded-lg bg-[#6366F1] text-white text-sm font-medium hover:bg-[#5558E6]"
          >
            + 新增 MCP
          </Link>
        }
      />

      {/* Status filter */}
      <div className="flex gap-2 mb-6 flex-wrap">
        {STATUS_FILTERS.map((tab) => (
          <button
            key={tab.key}
            onClick={() => setStatusFilter(tab.key)}
            className={`px-3 py-1.5 text-sm rounded-lg border transition-colors ${
              statusFilter === tab.key
                ? "bg-[var(--accent)] text-white border-[var(--accent)]"
                : "border-[var(--border)] text-[var(--text-2)] hover:bg-[var(--bg-hover)]"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="text-[var(--text-3)] py-8 text-center">加载中...</div>
      ) : (
        <div className="border border-[var(--border)] rounded-lg overflow-hidden bg-[var(--bg-surface)]">
          <table className="w-full">
            <thead className="bg-[var(--bg-base)] border-b border-[var(--border)]">
              <tr className="text-left text-xs font-semibold text-[var(--text-3)] uppercase tracking-wider">
                <th className="px-4 py-3">名称</th>
                <th className="px-4 py-3">传输</th>
                <th className="px-4 py-3">命令 / URL</th>
                <th className="px-4 py-3">状态</th>
                <th className="px-4 py-3 text-right">部署数</th>
                <th className="px-4 py-3 text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((m) => (
                <tr key={m.id} className="border-t border-[var(--divider)] hover:bg-[var(--bg-hover)]">
                  <td className="px-4 py-3">
                    <Link
                      href={`/mcp/${m.name}`}
                      className="font-semibold text-[var(--text-0)] hover:underline"
                    >
                      {m.display_name}
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    <span className="text-xs px-2 py-0.5 rounded bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300">
                      {m.spec.server_type.toUpperCase()}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <code className="text-xs text-[var(--text-2)] truncate block max-w-[260px]">
                      {m.spec.command
                        ? `${m.spec.command} ${m.spec.args.join(" ")}`
                        : m.spec.url}
                    </code>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-block px-2 py-0.5 text-xs font-medium rounded-full ${
                        STATUS_COLORS[m.status] || STATUS_COLORS.draft
                      }`}
                    >
                      {STATUS_LABELS[m.status] || m.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right text-sm">{m.install_count}</td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex items-center gap-3 justify-end">
                      {renderActions(m)}
                      <Link
                        href={`/mcp/${m.name}`}
                        className="text-xs text-[#6366F1] hover:underline"
                      >
                        查看
                      </Link>
                      <Link
                        href={`/admin/mcp/${m.id}/edit`}
                        className="text-xs text-[var(--text-1)] hover:underline"
                      >
                        编辑
                      </Link>
                      <button
                        onClick={() => remove(m)}
                        className="text-xs text-red-500 hover:underline"
                      >
                        删除
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[var(--text-3)]">
                    {statusFilter === "all"
                      ? "还没有 MCP, 点右上角\"新增 MCP\"开始录入"
                      : "该状态下没有 MCP"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

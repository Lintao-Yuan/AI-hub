"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { api } from "@/lib/api";
import { ResourceAdminTabs } from "@/components/admin/ResourceAdminTabs";
import type { Plugin, PluginListResponse } from "@/lib/types";
import { CategoryBadge } from "@/components/ui/CategoryBadge";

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

export default function AdminPluginListPage() {
  const params = useSearchParams();
  const [items, setItems] = useState<Plugin[]>([]);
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
      setStatusFilter("pending_review");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const load = async () => {
    setLoading(true);
    try {
      const data = await api.get<PluginListResponse>(`/api/plugin?page_size=100&status=all&view=all`);
      setItems(data.items);
      setTotal(data.total);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const remove = async (p: Plugin) => {
    if (!confirm(`确定删除 Plugin "${p.display_name}" (${p.name})?`)) return;
    try {
      await api.delete(`/api/admin/plugin/${p.id}`);
      await load();
    } catch (e: any) {
      alert(`删除失败: ${e.message}`);
    }
  };

  const sync = async (p: Plugin) => {
    if (
      !confirm(
        `从 GitHub 重新拉取 ${p.name} 的 plugin.json?\n\n` +
        `作用:回到上游仓库,重新读取 .claude-plugin/plugin.json,刷新缓存的描述、` +
        `版本、包含的 skills/commands/agents/hooks/mcp 组件列表,并把锁定的 git_sha 升级到 HEAD。\n\n` +
        `什么时候用:上游作者发了新版,你想让 HCT Hub 跟进。\n\n` +
        `不会影响:已经安装到本地的用户(他们装的还是当时锁的 SHA,需要重新部署才会拿到新版)。`
      )
    ) return;
    setActionLoading(p.id);
    try {
      await api.post(`/api/admin/plugin/${p.id}/sync`, {});
      showToast(`同步成功`);
      await load();
    } catch (e: any) {
      alert(`同步失败: ${e.message}`);
    } finally {
      setActionLoading(null);
    }
  };

  const updateStatus = async (
    p: Plugin,
    status: string,
    reviewComment?: string,
    confirmMsg?: string
  ) => {
    if (confirmMsg && !confirm(confirmMsg)) return;
    setActionLoading(p.id);
    try {
      const body: Record<string, unknown> = { status };
      if (reviewComment !== undefined) body.review_comment = reviewComment;
      await api.patch(`/api/admin/plugin/${p.id}`, body);
      showToast(`操作成功`);
      await load();
    } catch (e: any) {
      alert(`操作失败: ${e.message}`);
    } finally {
      setActionLoading(null);
    }
  };

  const handleReject = (p: Plugin) => {
    const reason = window.prompt("请输入拒绝原因:");
    if (reason === null) return;
    if (!reason.trim()) {
      alert("拒绝原因不能为空");
      return;
    }
    void updateStatus(p, "rejected", reason.trim());
  };

  const renderActions = (p: Plugin) => {
    const busy = actionLoading === p.id;
    if (p.status === "pending_review") {
      return (
        <div className="flex items-center gap-2 justify-end">
          <button
            disabled={busy}
            onClick={() => updateStatus(p, "published")}
            className="px-2.5 py-1 text-xs font-medium rounded-md bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            通过
          </button>
          <button
            disabled={busy}
            onClick={() => handleReject(p)}
            className="px-2.5 py-1 text-xs font-medium rounded-md bg-red-600 text-white hover:bg-red-700 disabled:opacity-50"
          >
            拒绝
          </button>
        </div>
      );
    }
    if (p.status === "published") {
      return (
        <button
          disabled={busy}
          onClick={() => updateStatus(p, "draft", undefined, `确定下架 ${p.display_name} 吗?`)}
          className="px-2.5 py-1 text-xs font-medium rounded-md border border-[var(--border)] text-[var(--text-2)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
        >
          {busy ? "..." : "下架"}
        </button>
      );
    }
    if (p.status === "draft" || p.status === "rejected") {
      return (
        <button
          disabled={busy}
          onClick={() => updateStatus(p, "published")}
          className="px-2.5 py-1 text-xs font-medium rounded-md bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          {busy ? "..." : "上架"}
        </button>
      );
    }
    return <span className="text-[var(--text-3)] text-xs">—</span>;
  };

  const filtered =
    statusFilter === "all" ? items : items.filter((p) => p.status === statusFilter);

  return (
    <div>
      {toast && (
        <div className="fixed top-4 right-4 z-50 px-4 py-2.5 rounded-lg bg-emerald-600 text-white text-sm font-medium shadow-lg">
          {toast}
        </div>
      )}
      <ResourceAdminTabs
        title="Plugin"
        description={`管理 Claude Code Plugin,共 ${total} 个。`}
        tabs={[
          { href: "/admin/plugins", label: "列表 / 审核" },
          { href: "/admin/plugins/analytics", label: "分析" },
        ]}
        rightSlot={
          <Link
            href="/publish/plugin"
            className="px-4 py-2 rounded-lg bg-[#6366F1] text-white text-sm font-medium hover:bg-[#5558E6]"
          >
            📥 去收录页
          </Link>
        }
      />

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
                <th className="px-4 py-3">分类</th>
                <th className="px-4 py-3">来源</th>
                <th className="px-4 py-3">状态</th>
                <th className="px-4 py-3 text-right">部署数</th>
                <th className="px-4 py-3 text-right">操作</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((p) => (
                <tr key={p.id} className="border-t border-[var(--divider)] hover:bg-[var(--bg-hover)]">
                  <td className="px-4 py-3">
                    <Link
                      href={`/plugins/${p.name}`}
                      className="font-semibold text-[var(--text-0)] hover:underline"
                    >
                      {p.display_name}
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    <CategoryBadge value={p.spec.category} />
                  </td>
                  <td className="px-4 py-3">
                    <code className="text-xs text-[var(--text-2)] truncate block max-w-[280px]">
                      {p.spec.source_repo}
                      {p.spec.source_path ? `/${p.spec.source_path}` : ""}
                      {p.spec.git_sha ? ` @ ${p.spec.git_sha.slice(0, 8)}` : ""}
                    </code>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-block px-2 py-0.5 text-xs font-medium rounded-full ${
                        STATUS_COLORS[p.status] || STATUS_COLORS.draft
                      }`}
                    >
                      {STATUS_LABELS[p.status] || p.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right text-sm">{p.install_count}</td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex items-center gap-3 justify-end">
                      {renderActions(p)}
                      <Link href={`/plugins/${p.name}`} className="text-xs text-[#6366F1] hover:underline">
                        查看
                      </Link>
                      <Link
                        href={`/admin/plugins/${p.id}/edit`}
                        className="text-xs text-[var(--text-1)] hover:underline"
                      >
                        编辑
                      </Link>
                      {p.spec.source_type === "github" && (
                        <button
                          onClick={() => sync(p)}
                          className="text-xs text-[var(--text-1)] hover:underline"
                          title="从 GitHub 重拉 plugin.json,刷新描述/组件并把 SHA 升到 HEAD"
                        >
                          🔄 同步
                        </button>
                      )}
                      <button
                        onClick={() => remove(p)}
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
                      ? "还没有 Plugin, 让用户去 /publish/plugin 收录,管理员在这里审核"
                      : "该状态下没有 Plugin"}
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

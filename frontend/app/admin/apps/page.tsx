"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, API_BASE } from "@/lib/api";
import type { AppListResponse, InternalApp } from "@/lib/types";
import { ResourceAdminTabs } from "@/components/admin/ResourceAdminTabs";
import { CategoryBadge } from "@/components/ui/CategoryBadge";

const fullIconUrl = (u: string | null): string | null => {
  if (!u) return null;
  return u.startsWith("http") ? u : `${API_BASE}${u}`;
};

export default function AdminAppsPage() {
  const [items, setItems] = useState<InternalApp[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const data = await api.get<AppListResponse>(`/api/admin/apps?page_size=200`);
      setItems(data.items);
      setTotal(data.total);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const remove = async (a: InternalApp) => {
    if (!confirm(`确定删除应用 "${a.display_name}" (${a.name})?\n删除后无法恢复。如果只是想隐藏,请改用「下架」。`)) return;
    try {
      await api.delete(`/api/admin/apps/${a.id}`);
      await load();
    } catch (e: any) {
      alert(`删除失败: ${e.message}`);
    }
  };

  const toggleStatus = async (a: InternalApp) => {
    const newStatus = a.status === "published" ? "archived" : "published";
    const verb = newStatus === "archived" ? "下架" : "上架";
    const note = prompt(`${verb}原因(会写入变更记录,留空跳过):`, "");
    if (note === null) return; // 用户取消
    setBusyId(a.id);
    try {
      const body: Record<string, unknown> = { status: newStatus };
      if (note.trim()) body.changelog_note = `${verb}: ${note.trim()}`;
      else body.changelog_note = verb;
      await api.patch(`/api/admin/apps/${a.id}`, body);
      await load();
    } catch (e: any) {
      alert(`${verb}失败: ${e.message}`);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="px-6 md:px-10 py-6">
      <ResourceAdminTabs
        title="应用管理"
        description={`仅管理员可录入。共 ${total} 个应用。`}
        tabs={[{ href: "/admin/apps", label: "列表" }]}
        rightSlot={
          <Link
            href="/admin/apps/new"
            className="px-4 py-2 rounded-lg bg-[var(--accent)] text-white text-sm font-medium hover:opacity-90"
          >
            + 新增应用
          </Link>
        }
      />

      {loading ? (
        <div className="text-[var(--text-3)] py-12 text-center">加载中…</div>
      ) : items.length === 0 ? (
        <div className="text-[var(--text-3)] py-12 text-center">还没有应用,点右上角新增一个吧。</div>
      ) : (
        <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-[var(--bg-muted)]/40 text-[var(--text-2)] text-[12px] uppercase tracking-wider">
                <th className="text-left px-4 py-3">应用</th>
                <th className="text-left px-4 py-3">URL</th>
                <th className="text-left px-4 py-3">分类</th>
                <th className="text-left px-4 py-3">可见性</th>
                <th className="text-left px-4 py-3">状态</th>
                <th className="text-right px-4 py-3 w-[280px]">操作</th>
              </tr>
            </thead>
            <tbody>
              {items.map((a, i) => (
                <tr
                  key={a.id}
                  className={`${i > 0 ? "border-t border-[var(--divider)]" : ""} hover:bg-[var(--bg-hover)]`}
                >
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-lg bg-[var(--bg-muted)] flex items-center justify-center text-xl flex-shrink-0 overflow-hidden">
                        {a.icon_url ? (
                          <img src={fullIconUrl(a.icon_url)!} alt="" className="w-full h-full object-cover" />
                        ) : (
                          a.icon_emoji
                        )}
                      </div>
                      <div className="min-w-0">
                        <Link
                          href={`/apps/${a.name}`}
                          className="font-semibold text-[var(--text-0)] hover:underline block truncate"
                        >
                          {a.display_name}
                        </Link>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 max-w-[240px]">
                    <a
                      href={a.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[12px] text-[var(--text-2)] font-mono hover:text-[var(--accent)] truncate block"
                      title={a.url}
                    >
                      {a.url}
                    </a>
                  </td>
                  <td className="px-4 py-3">{a.category && <CategoryBadge value={a.category} size="sm" />}</td>
                  <td className="px-4 py-3 text-[12px] text-[var(--text-2)]">
                    {a.is_public ? "全员" : "仅管理员"}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
                        a.status === "published"
                          ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400"
                          : "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400"
                      }`}
                    >
                      {a.status === "published" ? "已发布" : "已下架"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      <Link
                        href={`/apps/${a.name}`}
                        target="_blank"
                        className="text-[12px] py-1 px-2.5 rounded-md border border-[var(--border)] hover:bg-[var(--bg-muted)]"
                      >
                        查看
                      </Link>
                      <button
                        onClick={() => void toggleStatus(a)}
                        disabled={busyId === a.id}
                        className={`text-[12px] py-1 px-2.5 rounded-md border transition-colors disabled:opacity-50 ${
                          a.status === "published"
                            ? "border-amber-200 text-amber-700 hover:bg-amber-50 dark:border-amber-800 dark:text-amber-400 dark:hover:bg-amber-900/20"
                            : "border-emerald-200 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:text-emerald-400 dark:hover:bg-emerald-900/20"
                        }`}
                      >
                        {a.status === "published" ? "下架" : "上架"}
                      </button>
                      <Link
                        href={`/admin/apps/${a.id}/edit`}
                        className="text-[12px] py-1 px-2.5 rounded-md border border-[var(--border)] hover:bg-[var(--bg-muted)]"
                      >
                        编辑
                      </Link>
                      <button
                        onClick={() => void remove(a)}
                        className="text-[12px] py-1 px-2.5 rounded-md text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20"
                      >
                        删除
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

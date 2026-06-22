"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { ResourceAdminTabs } from "@/components/admin/ResourceAdminTabs";
import type { Skill, PagedResponse } from "@/lib/types";

type SkillStatus = "pending_review" | "published" | "draft" | "rejected";

const STATUS_LABELS: Record<SkillStatus, string> = {
  pending_review: "待审核",
  published: "已发布",
  draft: "草稿",
  rejected: "已拒绝",
};

const STATUS_COLORS: Record<SkillStatus, string> = {
  pending_review: "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400",
  published: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400",
  draft: "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400",
  rejected: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
};

const TABS: { key: string; label: string }[] = [
  { key: "all", label: "全部" },
  { key: "pending_review", label: "待审核" },
  { key: "published", label: "已发布" },
  { key: "draft", label: "草稿" },
  { key: "rejected", label: "已拒绝" },
];

const PAGE_SIZE = 20;

export default function AdminSkillsPage() {
  useAuth();
  const [skills, setSkills] = useState<Skill[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("all");
  const [page, setPage] = useState(1);
  const [actionLoading, setActionLoading] = useState<number | null>(null);
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null);

  const showToast = (message: string, type: "success" | "error") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3000);
  };

  const totalPages = Math.ceil(total / PAGE_SIZE);

  const fetchSkills = useCallback(() => {
    setLoading(true);
    const params = new URLSearchParams({
      page: String(page),
      page_size: String(PAGE_SIZE),
    });
    if (activeTab !== "all") params.set("status", activeTab);

    api
      .get<PagedResponse<Skill>>(`/api/admin/skills?${params}`)
      .then((data) => {
        setSkills(data.items);
        setTotal(data.total);
      })
      .catch((err) => {
        showToast(`加载失败: ${err.message}`, "error");
        setSkills([]);
        setTotal(0);
      })
      .finally(() => setLoading(false));
  }, [activeTab, page]);

  useEffect(() => {
    fetchSkills();
  }, [fetchSkills]);

  useEffect(() => {
    setPage(1);
  }, [activeTab]);

  const changeStatus = async (id: number, status: string, reason?: string) => {
    setActionLoading(id);
    try {
      await api.patch(`/api/admin/skills/${id}/status`, { status, reason });
      showToast("操作成功", "success");
      fetchSkills();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "操作失败";
      showToast(msg, "error");
    } finally {
      setActionLoading(null);
    }
  };

  const handleApprove = (id: number) => changeStatus(id, "published");

  const handleReject = (id: number) => {
    const reason = window.prompt("请输入拒绝原因:");
    if (reason === null) return;
    if (!reason.trim()) {
      showToast("拒绝原因不能为空", "error");
      return;
    }
    changeStatus(id, "rejected", reason.trim());
  };

  const handleUnpublish = (id: number) => changeStatus(id, "draft");

  const handleDelete = async (skill: Skill) => {
    if (!confirm(`确定删除 Skill "${skill.display_name}" (${skill.name})？删除后无法恢复。`)) return;
    setActionLoading(skill.id);
    try {
      await api.delete(`/api/admin/skills/${skill.id}`);
      showToast("已删除", "success");
      fetchSkills();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "删除失败";
      showToast(msg, "error");
    } finally {
      setActionLoading(null);
    }
  };

  const renderActions = (skill: Skill) => {
    const busy = actionLoading === skill.id;
    const status = skill.status as SkillStatus;
    const statusBtn = (() => {
      if (status === "pending_review") {
        return (
          <>
            <button
              disabled={busy}
              onClick={() => handleApprove(skill.id)}
              className="px-2.5 py-1 text-xs font-medium rounded-md bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 transition-colors"
            >
              {busy ? "..." : "批准"}
            </button>
            <button
              disabled={busy}
              onClick={() => handleReject(skill.id)}
              className="px-2.5 py-1 text-xs font-medium rounded-md bg-red-600 text-white hover:bg-red-700 disabled:opacity-50 transition-colors"
            >
              拒绝
            </button>
          </>
        );
      }
      if (status === "published") {
        return (
          <button
            disabled={busy}
            onClick={() => handleUnpublish(skill.id)}
            className="px-2.5 py-1 text-xs font-medium rounded-md border border-[var(--border)] text-[var(--text-2)] hover:bg-[var(--bg-hover)] disabled:opacity-50 transition-colors"
          >
            {busy ? "..." : "下架"}
          </button>
        );
      }
      if (status === "draft" || status === "rejected") {
        return (
          <button
            disabled={busy}
            onClick={() => handleApprove(skill.id)}
            className="px-2.5 py-1 text-xs font-medium rounded-md bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 transition-colors"
          >
            {busy ? "..." : "发布"}
          </button>
        );
      }
      return null;
    })();

    return (
      <div className="flex items-center gap-3 justify-end">
        {statusBtn}
        <Link
          href={`/skills/${skill.name}`}
          className="text-xs text-[#6366F1] hover:underline"
        >
          查看
        </Link>
        <Link
          href={`/admin/skills/${skill.id}/edit`}
          className="text-xs text-[var(--text-2)] hover:text-[var(--accent)] hover:underline"
        >
          编辑
        </Link>
        <button
          onClick={() => handleDelete(skill)}
          disabled={busy}
          className="text-xs text-red-500 hover:underline disabled:opacity-50"
        >
          删除
        </button>
      </div>
    );
  };

  return (
    <AuthGuard requireAdmin>
      <>
        <ResourceAdminTabs
          title="Skills"
          description={`审核和管理所有 Skill,共 ${total} 个。`}
          tabs={[
            { href: "/admin/skills", label: "列表 / 审核" },
            { href: "/admin/skill-analytics", label: "分析" },
          ]}
        />

        {/* Status Tabs */}
        <div className="flex gap-2 mb-6 flex-wrap">
          {TABS.map((tab) => (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={`px-3 py-1.5 text-sm rounded-lg border transition-colors ${
                activeTab === tab.key
                  ? "bg-[var(--accent)] text-white border-[var(--accent)]"
                  : "border-[var(--border)] text-[var(--text-2)] hover:bg-[var(--bg-hover)]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Table */}
        {loading ? (
          <div className="space-y-3">
            {[...Array(5)].map((_, i) => (
              <div key={i} className="h-12 w-full rounded-lg bg-[var(--bg-muted)] animate-pulse" />
            ))}
          </div>
        ) : skills.length === 0 ? (
          <div className="text-center py-16 text-[var(--text-3)] border border-dashed border-[var(--border)] rounded-xl">
            暂无数据
          </div>
        ) : (
          <div className="border border-[var(--border)] rounded-xl overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-[var(--bg-muted)]">
                  <th className="text-left px-4 py-3 font-medium text-[var(--text-2)]">名称</th>
                  <th className="text-left px-4 py-3 font-medium text-[var(--text-2)]">来源</th>
                  <th className="text-left px-4 py-3 font-medium text-[var(--text-2)]">状态</th>
                  <th className="text-left px-4 py-3 font-medium text-[var(--text-2)]">安装量</th>
                  <th className="text-left px-4 py-3 font-medium text-[var(--text-2)]">更新时间</th>
                  <th className="text-left px-4 py-3 font-medium text-[var(--text-2)]">操作</th>
                </tr>
              </thead>
              <tbody>
                {skills.map((skill) => {
                  const st = skill.status as SkillStatus;
                  return (
                    <tr
                      key={skill.id}
                      className="border-t border-[var(--divider)] hover:bg-[var(--bg-hover)] transition-colors"
                    >
                      <td className="px-4 py-3">
                        <Link
                          href={`/skills/${skill.name}`}
                          className="font-medium text-[var(--text-0)] hover:underline"
                        >
                          {skill.display_name}
                        </Link>
                      </td>
                      <td className="px-4 py-3">
                        {skill.source === "third_party" ? (
                          <a
                            href={`https://github.com/${skill.github_owner}/${skill.github_repo_name}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-purple-600 dark:text-purple-400 hover:underline"
                          >
                            <svg className="w-3 h-3" viewBox="0 0 16 16" fill="currentColor"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>
                            第三方
                          </a>
                        ) : (
                          <span className="text-xs text-[var(--text-3)]">内部</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-block px-2 py-0.5 text-xs font-medium rounded-full ${
                            STATUS_COLORS[st] || STATUS_COLORS.draft
                          }`}
                        >
                          {STATUS_LABELS[st] || st}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-[var(--text-2)]">
                        {skill.install_count.toLocaleString()}
                      </td>
                      <td className="px-4 py-3 text-[var(--text-3)]">
                        {new Date(skill.updated_at).toLocaleDateString("zh-CN")}
                      </td>
                      <td className="px-4 py-3">{renderActions(skill)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-center gap-2 mt-6">
            <button
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="px-3 py-1.5 text-sm border border-[var(--border)] rounded-lg text-[var(--text-2)] hover:bg-[var(--bg-hover)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              上一页
            </button>
            <span className="text-sm text-[var(--text-2)]">
              {page} / {totalPages}
            </span>
            <button
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="px-3 py-1.5 text-sm border border-[var(--border)] rounded-lg text-[var(--text-2)] hover:bg-[var(--bg-hover)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              下一页
            </button>
          </div>
        )}

        {/* Toast */}
        {toast && (
          <div
            className={`fixed bottom-6 right-6 px-4 py-3 rounded-xl text-sm font-medium shadow-lg z-50 transition-all ${
              toast.type === "success"
                ? "bg-emerald-600 text-white"
                : "bg-red-600 text-white"
            }`}
          >
            {toast.message}
          </div>
        )}
      </>
    </AuthGuard>
  );
}

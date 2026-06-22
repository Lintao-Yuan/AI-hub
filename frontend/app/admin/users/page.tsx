"use client";

import { useEffect, useState, useCallback } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { AuthGuard } from "@/components/auth/AuthGuard";
import type { PagedResponse } from "@/lib/types";

/* ── Types ── */
interface AdminUser {
  id: number;
  name: string;
  email: string | null;
  avatar_url: string | null;
  department_id: number | null;
  role: string;
  status: string;
  last_login_at: string | null;
}

/* ── Constants ── */
const PAGE_SIZE = 50;

const ROLE_LABELS: Record<string, string> = {
  super_admin: "超级管理员",
  admin: "管理员",
  user: "普通用户",
};

const ROLE_OPTIONS = [
  { value: "", label: "全部角色" },
  { value: "user", label: "普通用户" },
  { value: "admin", label: "管理员" },
  { value: "super_admin", label: "超级管理员" },
];

const STATUS_OPTIONS = [
  { value: "", label: "全部状态" },
  { value: "active", label: "活跃" },
  { value: "disabled", label: "禁用" },
];

/* ── Avatar Gradient Palettes ── */
const AVATAR_GRADIENTS = [
  "from-indigo-500 to-purple-500",
  "from-emerald-500 to-teal-500",
  "from-amber-500 to-orange-500",
  "from-rose-500 to-pink-500",
  "from-sky-500 to-cyan-500",
];

function getAvatarGradient(id: number): string {
  return AVATAR_GRADIENTS[id % AVATAR_GRADIENTS.length];
}

function getInitial(name: string): string {
  return name.charAt(0);
}

/* ── Component ── */
export default function AdminUsersPage() {
  useAuth();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);

  /* Filters */
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  /* Role change state */
  const [changingRoleId, setChangingRoleId] = useState<number | null>(null);

  /* Toast */
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null);

  const showToast = (message: string, type: "success" | "error") => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3000);
  };

  const totalPages = Math.ceil(total / PAGE_SIZE);

  /* Fetch users */
  const fetchUsers = useCallback(() => {
    setLoading(true);
    const params = new URLSearchParams({
      page: String(page),
      page_size: String(PAGE_SIZE),
    });
    if (roleFilter) params.set("role", roleFilter);
    if (statusFilter) params.set("status", statusFilter);
    if (search.trim()) params.set("search", search.trim());

    api
      .get<PagedResponse<AdminUser>>(`/api/admin/users?${params}`)
      .then((data) => {
        setUsers(data.items);
        setTotal(data.total);
      })
      .catch(() => {
        setUsers([]);
        setTotal(0);
      })
      .finally(() => setLoading(false));
  }, [page, roleFilter, statusFilter, search]);

  useEffect(() => {
    const timer = setTimeout(() => fetchUsers(), 300);
    return () => clearTimeout(timer);
  }, [fetchUsers]);

  /* Reset page when filters change */
  useEffect(() => {
    setPage(1);
  }, [roleFilter, statusFilter, search]);

  /* Role change handler */
  const handleRoleChange = async (user: AdminUser, newRole: string) => {
    if (newRole === user.role) return;
    const newLabel = ROLE_LABELS[newRole] || newRole;
    const confirmed = window.confirm(
      `确认将「${user.name}」的角色改为「${newLabel}」？`
    );
    if (!confirmed) return;

    setChangingRoleId(user.id);
    try {
      await api.patch(`/api/admin/users/${user.id}/role`, { role: newRole });
      setUsers((prev) =>
        prev.map((u) => (u.id === user.id ? { ...u, role: newRole } : u))
      );
      showToast(`已将「${user.name}」的角色修改为「${newLabel}」`, "success");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "未知错误";
      showToast(`角色修改失败: ${msg}`, "error");
    } finally {
      setChangingRoleId(null);
    }
  };

  return (
    <AuthGuard requireAdmin>
      <div className="max-w-[1200px] mx-auto px-6 md:px-10 py-10">
        {/* Header */}
        <h1 className="font-display text-[28px] text-[var(--text-0)] mb-1">
          用户管理
        </h1>
        <p className="text-[var(--text-2)] text-sm font-light mb-8">
          管理平台用户角色与状态，共 {total} 位用户。
        </p>

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center gap-3 mb-6">
          {/* Search */}
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <svg
              className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-3)]"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
            </svg>
            <input
              type="text"
              placeholder="搜索用户姓名、邮箱..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 text-sm border border-[var(--border)] rounded-xl bg-[var(--bg-surface)] text-[var(--text-0)] placeholder:text-[var(--text-3)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] focus:border-transparent transition-shadow"
            />
          </div>

          {/* Role Filter */}
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="px-3 py-2.5 text-sm border border-[var(--border)] rounded-xl bg-[var(--bg-surface)] text-[var(--text-1)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] focus:border-transparent transition-shadow cursor-pointer"
          >
            {ROLE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          {/* Status Filter */}
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2.5 text-sm border border-[var(--border)] rounded-xl bg-[var(--bg-surface)] text-[var(--text-1)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] focus:border-transparent transition-shadow cursor-pointer"
          >
            {STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        {/* Table */}
        <div className="border border-[var(--border)] rounded-xl overflow-hidden bg-[var(--bg-surface)]">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-[var(--bg-muted)]">
                  <th className="text-left px-5 py-3.5 font-medium text-[var(--text-2)]">
                    用户
                  </th>
                  <th className="text-left px-4 py-3.5 font-medium text-[var(--text-2)]">
                    部门
                  </th>
                  <th className="text-left px-4 py-3.5 font-medium text-[var(--text-2)]">
                    角色
                  </th>
                  <th className="text-left px-4 py-3.5 font-medium text-[var(--text-2)]">
                    状态
                  </th>
                  <th className="text-left px-4 py-3.5 font-medium text-[var(--text-2)]">
                    最后登录
                  </th>
                  <th className="text-left px-4 py-3.5 font-medium text-[var(--text-2)]">
                    操作
                  </th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  [...Array(6)].map((_, i) => (
                    <tr key={i} className="border-t border-[var(--divider)]">
                      {[...Array(6)].map((_, j) => (
                        <td key={j} className="px-4 py-4">
                          <div className="h-4 w-20 bg-[var(--bg-muted)] rounded animate-pulse" />
                        </td>
                      ))}
                    </tr>
                  ))
                ) : users.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-16 text-center text-[var(--text-3)]">
                      暂无匹配用户
                    </td>
                  </tr>
                ) : (
                  users.map((user) => (
                    <tr
                      key={user.id}
                      className="border-t border-[var(--divider)] hover:bg-[var(--bg-hover)] transition-colors"
                    >
                      {/* User (avatar + name + email) */}
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          {user.avatar_url ? (
                            <img
                              src={user.avatar_url}
                              alt={user.name}
                              className="w-9 h-9 rounded-full object-cover flex-shrink-0"
                            />
                          ) : (
                            <div
                              className={`w-9 h-9 rounded-full bg-gradient-to-br ${getAvatarGradient(user.id)} flex items-center justify-center flex-shrink-0`}
                            >
                              <span className="text-white text-xs font-semibold">
                                {getInitial(user.name)}
                              </span>
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="font-medium text-[var(--text-0)] truncate">
                              {user.name}
                            </div>
                            <div className="text-xs text-[var(--text-3)] truncate">
                              {user.email || "---"}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Department */}
                      <td className="px-4 py-3.5 text-[var(--text-2)]">
                        {user.department_id || "---"}
                      </td>

                      {/* Role (dropdown) */}
                      <td className="px-4 py-3.5">
                        {user.role === "super_admin" ? (
                          <span className="inline-block px-2 py-0.5 text-xs font-medium rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300">
                            {ROLE_LABELS.super_admin}
                          </span>
                        ) : (
                          <select
                            value={user.role}
                            onChange={(e) => handleRoleChange(user, e.target.value)}
                            disabled={changingRoleId === user.id}
                            className={`px-2 py-1 text-xs font-medium rounded-lg border transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-[var(--accent)] ${
                              changingRoleId === user.id ? "opacity-50 cursor-wait" : ""
                            } ${
                              user.role === "admin"
                                ? "border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-900/20 dark:text-indigo-300"
                                : "border-[var(--border)] bg-[var(--bg-surface)] text-[var(--text-2)]"
                            }`}
                          >
                            <option value="user">普通用户</option>
                            <option value="admin">管理员</option>
                          </select>
                        )}
                      </td>

                      {/* Status */}
                      <td className="px-4 py-3.5">
                        {user.status === "active" ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400" />
                            活跃
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium rounded-full bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400">
                            <span className="w-1.5 h-1.5 rounded-full bg-red-500 dark:bg-red-400" />
                            禁用
                          </span>
                        )}
                      </td>

                      {/* Last Login */}
                      <td className="px-4 py-3.5 text-[var(--text-3)] text-xs">
                        {user.last_login_at
                          ? new Date(user.last_login_at).toLocaleString("zh-CN", {
                              month: "2-digit",
                              day: "2-digit",
                              hour: "2-digit",
                              minute: "2-digit",
                            })
                          : "从未登录"}
                      </td>

                      {/* Actions */}
                      <td className="px-4 py-3.5">
                        <span className="text-[var(--text-3)] text-xs">---</span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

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
      </div>
    </AuthGuard>
  );
}

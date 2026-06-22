"use client";

import { useCallback, useEffect, useState } from "react";

import { api } from "@/lib/api";
import { useToast } from "@/components/ui/Toast";

interface SkillVersion {
  id: number;
  version: string;
  content_hash: string;
  git_commit_sha: string | null;
  changelog: string | null;
  author_id: number | null;
  is_yanked: boolean;
  is_current: boolean;
  created_at: string | null;
}

interface VersionListResponse {
  items: SkillVersion[];
  current_version_id: number | null;
}

interface Props {
  skillId: number;
  skillName: string;
}

export function SkillVersionHistory({ skillId, skillName }: Props) {
  const { showToast } = useToast();
  const [items, setItems] = useState<SkillVersion[]>([]);
  const [currentId, setCurrentId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState<number | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.get<VersionListResponse>(
        `/api/skills/${encodeURIComponent(skillName)}/versions`
      );
      setItems(data.items);
      setCurrentId(data.current_version_id);
    } catch (e: any) {
      showToast(`加载版本历史失败: ${e.message}`, "error");
    } finally {
      setLoading(false);
    }
  }, [skillName, showToast]);

  useEffect(() => {
    reload();
  }, [reload]);

  const handleRollback = async (v: SkillVersion) => {
    if (!confirm(`确认把当前版本回退到 ${v.version}?\n所有用户下次更新时会自动拉到这个版本。`))
      return;
    setActing(v.id);
    try {
      await api.post(`/api/admin/skills/${skillId}/rollback`, { version_id: v.id });
      showToast(`已回退到 ${v.version}`, "success");
      await reload();
    } catch (e: any) {
      showToast(`回退失败: ${e.message}`, "error");
    } finally {
      setActing(null);
    }
  };

  if (loading) {
    return <div className="text-sm text-[var(--text-3)]">加载版本历史中...</div>;
  }

  if (items.length === 0) {
    return (
      <div className="text-sm text-[var(--text-3)] py-2">
        暂无版本记录(新发布的版本会出现在这里)
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="text-xs text-[var(--text-3)] mb-2">
        管理员或作者可以将"当前版本"回退到任意历史版本。
      </div>
      <div className="rounded-lg border border-[var(--border)] overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-[var(--bg-muted)] text-[var(--text-2)]">
            <tr>
              <th className="text-left px-3 py-2 font-medium">版本</th>
              <th className="text-left px-3 py-2 font-medium">Hash</th>
              <th className="text-left px-3 py-2 font-medium">Changelog</th>
              <th className="text-left px-3 py-2 font-medium">创建时间</th>
              <th className="text-right px-3 py-2 font-medium">操作</th>
            </tr>
          </thead>
          <tbody>
            {items.map((v) => {
              const isCurrent = v.id === currentId;
              return (
                <tr
                  key={v.id}
                  className={`border-t border-[var(--border)] ${
                    isCurrent ? "bg-[var(--accent-soft)]" : ""
                  }`}
                >
                  <td className="px-3 py-2">
                    <span className="font-mono">{v.version}</span>
                    {isCurrent && (
                      <span className="ml-2 px-1.5 py-0.5 text-xs bg-[var(--accent)] text-white rounded">
                        当前
                      </span>
                    )}
                    {v.is_yanked && (
                      <span className="ml-2 px-1.5 py-0.5 text-xs bg-red-500 text-white rounded">
                        已撤回
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 font-mono text-xs text-[var(--text-3)]">
                    {v.content_hash.slice(0, 10)}...
                  </td>
                  <td className="px-3 py-2 text-[var(--text-2)] max-w-xs truncate" title={v.changelog || ""}>
                    {v.changelog || "—"}
                  </td>
                  <td className="px-3 py-2 text-xs text-[var(--text-3)]">
                    {v.created_at
                      ? new Date(v.created_at).toLocaleString("zh-CN", { hour12: false })
                      : "—"}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <div className="inline-flex gap-2">
                      {!isCurrent && !v.is_yanked && (
                        <button
                          onClick={() => handleRollback(v)}
                          disabled={acting === v.id}
                          className="px-2 py-1 text-xs rounded bg-[var(--accent)] text-white hover:opacity-90 disabled:opacity-50"
                        >
                          回退到此版本
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

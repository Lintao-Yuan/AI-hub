"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { CommentEditor } from "./CommentEditor";
import { CommentItem, type CommentItemData } from "./CommentItem";

interface ListResp {
  items: CommentItemData[];
  total: number;
  page: number;
  page_size: number;
}

interface Props {
  type: "skill" | "mcp" | "plugin";
  name: string;
}

export function CommentSection({ type, name }: Props) {
  const { user } = useAuth();
  const [items, setItems] = useState<CommentItemData[]>([]);
  const [loading, setLoading] = useState(true);
  const [total, setTotal] = useState(0);
  // 各楼回复展开状态:rootId → CommentItemData[]
  const [replies, setReplies] = useState<Record<number, CommentItemData[]>>({});
  const [expandedRoots, setExpandedRoots] = useState<Set<number>>(new Set());

  const fetchList = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.get<ListResp>(`/api/${type}/${name}/comments?page=1&page_size=50`);
      setItems(data.items);
      setTotal(data.total);
    } catch {
      setItems([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [type, name]);

  useEffect(() => {
    fetchList();
  }, [fetchList]);

  const fetchReplies = useCallback(async (rootId: number) => {
    try {
      const data = await api.get<ListResp>(`/api/comments/${rootId}/replies?page=1&page_size=200`);
      setReplies((m) => ({ ...m, [rootId]: data.items }));
      setExpandedRoots((s) => {
        const next = new Set(s);
        next.add(rootId);
        return next;
      });
    } catch {/* swallow */}
  }, []);

  const handleTopSubmit = useCallback(async (content: string) => {
    await api.post(`/api/${type}/${name}/comments`, { content });
    await fetchList();
  }, [type, name, fetchList]);

  const handleReply = useCallback(async (parentId: number, content: string) => {
    await api.post(`/api/${type}/${name}/comments`, { content, parent_id: parentId });
    // 刷新顶层(reply_count) + 该楼回复
    await fetchList();
    // 找到该 parent 所在的 root
    const parent = items.find((c) => c.id === parentId)
      ?? Object.values(replies).flat().find((c) => c.id === parentId);
    const rootId = parent?.root_id ?? parentId;
    await fetchReplies(rootId);
  }, [type, name, fetchList, fetchReplies, items, replies]);

  if (loading) {
    return (
      <section className="mt-10 border-t border-[var(--border)] pt-8">
        <h2 className="text-lg font-semibold text-[var(--text-0)] mb-4">评论</h2>
        <div className="text-sm text-[var(--text-3)]">加载中...</div>
      </section>
    );
  }

  return (
    <section className="mt-10 border-t border-[var(--border)] pt-8">
      <h2 className="text-lg font-semibold text-[var(--text-0)] mb-4">
        评论 <span className="text-sm text-[var(--text-3)] font-normal">({total})</span>
      </h2>

      {/* Top-level editor */}
      {user ? (
        <div className="mb-6">
          <CommentEditor placeholder="说说你对这个资源的看法,@ 可提及他人" onSubmit={handleTopSubmit} />
        </div>
      ) : (
        <div className="mb-6 px-4 py-3 rounded-lg bg-[var(--bg-muted)] border border-[var(--border)] text-sm text-[var(--text-2)]">
          登录后可发表评论
        </div>
      )}

      {/* List */}
      {items.length === 0 ? (
        <div className="py-8 text-center text-sm text-[var(--text-3)]">还没有评论,来抢沙发</div>
      ) : (
        <div>
          {items.map((c) => (
            <div key={c.id}>
              <CommentItem comment={c} onReply={handleReply} onMutated={fetchList} />

              {/* Replies */}
              <div className="ml-11 pl-3 border-l border-[var(--divider)]">
                {/* 已展开 → 完整回复列表 */}
                {expandedRoots.has(c.id) && replies[c.id]?.map((r) => (
                  <CommentItem
                    key={r.id}
                    comment={r}
                    onReply={handleReply}
                    onMutated={async () => {
                      await fetchList();
                      await fetchReplies(c.id);
                    }}
                    isReply
                    showReplyButton
                  />
                ))}

                {/* 未展开 + 有回复 → 「展开 N 条回复」 */}
                {!expandedRoots.has(c.id) && (c.reply_count ?? 0) > 0 && (
                  <button
                    onClick={() => fetchReplies(c.id)}
                    className="my-2 text-xs text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    展开 {c.reply_count} 条回复 ↓
                  </button>
                )}

                {/* 已展开 → 收起按钮 */}
                {expandedRoots.has(c.id) && (replies[c.id]?.length ?? 0) > 0 && (
                  <button
                    onClick={() => setExpandedRoots((s) => {
                      const next = new Set(s);
                      next.delete(c.id);
                      return next;
                    })}
                    className="my-2 text-xs text-[var(--text-3)] hover:text-[var(--text-1)]"
                  >
                    收起回复 ↑
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

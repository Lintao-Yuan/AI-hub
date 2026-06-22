"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { CommentBody } from "./CommentBody";
import { CommentEditor } from "./CommentEditor";

export interface CommentItemData {
  id: number;
  resource_id: number;
  content: string;
  parent_id: number | null;
  root_id: number | null;
  reply_to_user_id: number | null;
  reply_to_user_name: string | null;
  author: { id: number; name: string; avatar_url: string | null } | null;
  created_at: string;
  edited_at: string | null;
  is_deleted: boolean;
  can_edit: boolean;
  can_delete: boolean;
  reply_count?: number;
}

interface Props {
  comment: CommentItemData;
  // 回复提交 — 由父组件 CommentSection 处理(它知道 type/name)
  onReply?: (parentId: number, content: string) => Promise<void>;
  // 编辑/删除完成后回调,通常用于刷新列表
  onMutated?: () => void;
  // 是否显示"回复"按钮(嵌套层 >1 隐藏)
  showReplyButton?: boolean;
  isReply?: boolean; // 是否在回复列表里(渲染样式略不同)
  /** 编辑/删除调用的 API 前缀。默认 `/api/comments`,应用走 `/api/app-comments`。 */
  modifyApiBase?: string;
}

function formatTime(iso: string): string {
  // 后端返回的 ISO 多数无 TZ 后缀(naive UTC)。补 Z 强制按 UTC 解析,
  // 否则浏览器会按本地时区(UTC+8)解读 → 时间会"早 8 小时"。
  const utcIso = /[Z+-]\d{2}:?\d{2}?$/.test(iso) ? iso : iso + "Z";
  const d = new Date(utcIso);
  const now = Date.now();
  const diff = now - d.getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "刚刚";
  if (mins < 60) return `${mins} 分钟前`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} 天前`;
  return d.toLocaleDateString("zh-CN");
}

function absoluteTime(iso: string): string {
  // tooltip 用 — 完整年月日 + 时分秒
  const utcIso = /[Z+-]\d{2}:?\d{2}?$/.test(iso) ? iso : iso + "Z";
  return new Date(utcIso).toLocaleString("zh-CN", { hour12: false });
}

export function CommentItem({ comment, onReply, onMutated, showReplyButton = true, isReply, modifyApiBase = "/api/comments" }: Props) {
  const [showReply, setShowReply] = useState(false);
  const [editing, setEditing] = useState(false);

  async function handleReply(content: string) {
    if (!onReply) return;
    await onReply(comment.id, content);
    setShowReply(false);
  }

  async function handleEditSubmit(content: string) {
    await api.patch(`${modifyApiBase}/${comment.id}`, { content });
    setEditing(false);
    onMutated?.();
  }

  async function handleDelete() {
    if (!confirm("确认删除这条评论?")) return;
    await api.delete(`${modifyApiBase}/${comment.id}`);
    onMutated?.();
  }

  if (comment.is_deleted) {
    return (
      <div className={`py-3 ${isReply ? "" : "border-b border-[var(--divider)]"}`}>
        <div className="text-xs italic text-[var(--text-3)]">
          {comment.author?.name ? `${comment.author.name} 的评论已删除` : "该评论已删除"}
        </div>
      </div>
    );
  }

  const author = comment.author;
  return (
    <div className={`py-3 ${isReply ? "" : "border-b border-[var(--divider)]"}`}>
      <div className="flex items-start gap-3">
        {/* avatar */}
        {author?.avatar_url ? (
          <img src={author.avatar_url} alt={author.name} className="w-8 h-8 rounded-full object-cover flex-shrink-0" />
        ) : (
          <span className="w-8 h-8 rounded-full bg-indigo-100 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-300 text-sm font-semibold flex items-center justify-center flex-shrink-0">
            {author?.name?.charAt(0).toUpperCase() ?? "?"}
          </span>
        )}
        <div className="flex-1 min-w-0">
          <div className="flex items-baseline flex-wrap gap-x-2 mb-1">
            <span className="text-sm font-medium text-[var(--text-0)]">{author?.name ?? "未知"}</span>
            <span
              className="text-xs text-[var(--text-3)] cursor-help"
              title={absoluteTime(comment.created_at)}
            >
              {formatTime(comment.created_at)}
            </span>
            {comment.edited_at && (
              <span
                className="text-xs text-[var(--text-3)] cursor-help"
                title={`编辑于 ${absoluteTime(comment.edited_at)}`}
              >
                · 已编辑
              </span>
            )}
            {isReply && comment.reply_to_user_name && (
              <span className="text-xs text-[var(--text-2)]">
                回复 <span className="text-indigo-600 dark:text-indigo-400">@{comment.reply_to_user_name}</span>:
              </span>
            )}
          </div>

          {editing ? (
            <CommentEditor
              autoFocus
              submitLabel="保存"
              onCancel={() => setEditing(false)}
              onSubmit={handleEditSubmit}
            />
          ) : (
            <CommentBody content={comment.content} />
          )}

          {!editing && (
            <div className="mt-1 flex items-center gap-3 text-xs text-[var(--text-3)]">
              {showReplyButton && (
                <button onClick={() => setShowReply((v) => !v)} className="hover:text-indigo-600">
                  {showReply ? "取消" : "回复"}
                </button>
              )}
              {comment.can_edit && (
                <button onClick={() => setEditing(true)} className="hover:text-indigo-600">
                  编辑
                </button>
              )}
              {comment.can_delete && (
                <button onClick={handleDelete} className="hover:text-red-500">
                  删除
                </button>
              )}
            </div>
          )}

          {showReply && !editing && (
            <div className="mt-2">
              <CommentEditor
                autoFocus
                placeholder={`回复 @${author?.name ?? ""}`}
                onCancel={() => setShowReply(false)}
                submitLabel="回复"
                onSubmit={handleReply}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

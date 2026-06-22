"use client";

import { useEffect, useRef, useState } from "react";
import { MentionTextarea, type MentionTextareaHandle } from "./MentionTextarea";

interface Props {
  placeholder?: string;
  submitLabel?: string;
  onCancel?: () => void;
  onSubmit: (content: string) => Promise<void> | void;
  autoFocus?: boolean;
}

const MAX_LEN = 500;

export function CommentEditor({ placeholder, submitLabel = "评论", onCancel, onSubmit, autoFocus }: Props) {
  const [content, setContent] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<MentionTextareaHandle>(null);

  useEffect(() => {
    if (autoFocus) ref.current?.focus();
  }, [autoFocus]);

  // 现在 textarea 直接显示 @名字,长度按显示文本算
  const visibleLen = content.length;
  const tooLong = visibleLen > MAX_LEN;
  const empty = !content.trim();

  async function handleSubmit() {
    if (empty || tooLong) return;
    setSubmitting(true);
    setError(null);
    try {
      // 提交前把 @名字 扩展回 @<at id="ou_xxx">名字</at>
      const serverContent = ref.current?.toServerFormat() ?? content;
      await onSubmit(serverContent);
      setContent("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "发送失败");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-2">
      <MentionTextarea
        ref={ref}
        value={content}
        onChange={setContent}
        placeholder={placeholder ?? "说说你的看法,@ 可提及他人"}
        rows={3}
      />
      <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-3)]">
        <span className={tooLong ? "text-red-500" : ""}>
          {visibleLen}/{MAX_LEN}
        </span>
        <div className="flex gap-2">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="px-3 py-1.5 rounded-lg text-sm border border-[var(--border)] text-[var(--text-2)] hover:bg-[var(--bg-muted)]"
            >
              取消
            </button>
          )}
          <button
            type="button"
            onClick={handleSubmit}
            disabled={submitting || empty || tooLong}
            className="px-4 py-1.5 rounded-lg text-sm font-medium bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {submitting ? "发送中..." : submitLabel}
          </button>
        </div>
      </div>
      {error && (
        <div className="text-xs text-red-500 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg px-3 py-2">
          {error}
        </div>
      )}
    </div>
  );
}

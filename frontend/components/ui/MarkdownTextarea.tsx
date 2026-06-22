"use client";

/**
 * MarkdownTextarea — 带 Edit / Preview 切换的 Markdown 输入框。
 *
 * 编辑态:普通 textarea。
 * 预览态:复用 <MarkdownRenderer> 渲染当前内容(空则提示)。
 * 右上角小提示栏列出常用语法,降低学习成本。
 */

import { useState, type ChangeEvent } from "react";

import { MarkdownRenderer } from "./MarkdownRenderer";

interface MarkdownTextareaProps {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  rows?: number;
  maxLength?: number;
  required?: boolean;
  className?: string;
  textareaClassName?: string;
}

export function MarkdownTextarea({
  value,
  onChange,
  placeholder,
  rows = 4,
  maxLength,
  required,
  className = "",
  textareaClassName,
}: MarkdownTextareaProps) {
  const [tab, setTab] = useState<"edit" | "preview">("edit");

  const handleChange = (e: ChangeEvent<HTMLTextAreaElement>) => onChange(e.target.value);

  const tabBtn = (active: boolean): string =>
    "px-2.5 py-0.5 rounded-md text-[11.5px] font-medium transition-colors " +
    (active
      ? "bg-[var(--bg-surface)] text-[var(--text-0)] shadow-[0_0_0_1px_var(--border),0_1px_2px_rgba(0,0,0,0.04)]"
      : "text-[var(--text-3)] hover:text-[var(--text-1)]");

  const defaultTaCls =
    "w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] " +
    "text-sm font-mono focus:outline-none focus:border-[var(--text-3)]";

  return (
    <div className={className}>
      <div className="flex items-center justify-between mb-1.5">
        <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-[var(--bg-muted)]/40">
          <button type="button" onClick={() => setTab("edit")} className={tabBtn(tab === "edit")}>
            编辑
          </button>
          <button type="button" onClick={() => setTab("preview")} className={tabBtn(tab === "preview")}>
            预览
          </button>
        </div>
        <div className="text-[10.5px] text-[var(--text-3)]">
          支持 Markdown:
          <code className="font-mono mx-0.5">**粗体**</code>
          <code className="font-mono mx-0.5">[链接](url)</code>
          <code className="font-mono mx-0.5">- 列表</code>
        </div>
      </div>

      {tab === "edit" ? (
        <textarea
          value={value}
          onChange={handleChange}
          placeholder={placeholder}
          rows={rows}
          maxLength={maxLength}
          required={required}
          className={textareaClassName ?? defaultTaCls}
        />
      ) : (
        <div
          className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] text-sm overflow-auto"
          style={{ minHeight: `${rows * 1.6}em` }}
        >
          {value.trim() ? (
            <div className="prose prose-sm dark:prose-invert max-w-none">
              <MarkdownRenderer content={value} />
            </div>
          ) : (
            <div className="text-[var(--text-3)] text-sm italic">尚未输入内容</div>
          )}
        </div>
      )}

      {maxLength != null && (
        <div className="mt-1 text-right text-[10.5px] text-[var(--text-3)]">
          {value.length}/{maxLength}
        </div>
      )}
    </div>
  );
}

/**
 * CodeBlock — 代码块,右上角 Copy 按钮。
 *
 * 两种变体:
 *   variant="light"(默认) — 浅灰底 #F5F5F5,文字 #525252,aitmpl 详情页 Install 风格
 *   variant="dark"          — 深底,适合需要高对比的场景
 */

"use client";

import { useState } from "react";
import { copyToClipboard } from "@/lib/share";

interface CodeBlockProps {
  code: string;
  language?: string;
  inline?: boolean;
  variant?: "light" | "dark";
  className?: string;
}

export function CodeBlock({
  code,
  language,
  inline = false,
  variant = "light",
  className = "",
}: CodeBlockProps) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    // HTTP 非 secure context 下 navigator.clipboard 不可用,
    // copyToClipboard 内部会自动走 textarea + execCommand fallback
    const ok = await copyToClipboard(code);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    }
  };

  if (inline) {
    return (
      <code className={`text-[13px] px-1.5 py-0.5 rounded bg-[var(--code-bg)] text-[var(--text-1)] font-mono ${className}`}>
        {code}
      </code>
    );
  }

  const isDark = variant === "dark";

  return (
    <div
      className={`relative group rounded-xl overflow-hidden border ${
        isDark
          ? "bg-[#0F1419] dark:bg-[#0A0C10] border-[#1F2937]"
          : "bg-[#F5F5F5] dark:bg-[#1A1E2A] border-[var(--border)]"
      } ${className}`}
    >
      {language && (
        <div
          className={`absolute top-2 left-3 text-[10px] uppercase tracking-wider font-medium ${
            isDark ? "text-zinc-500" : "text-[var(--text-3)]"
          }`}
        >
          {language}
        </div>
      )}
      <button
        type="button"
        onClick={copy}
        className={`absolute top-2 right-2 text-[11px] font-medium px-2.5 py-1 rounded-md transition-all ${
          isDark
            ? "bg-zinc-800/80 hover:bg-zinc-700 text-zinc-200 opacity-0 group-hover:opacity-100"
            : "bg-[var(--bg-surface)] hover:bg-[var(--bg-muted)] text-[var(--text-2)] border border-[var(--border)]"
        }`}
      >
        {copied ? "已复制" : "Copy"}
      </button>
      <pre
        className={`overflow-x-auto p-4 ${language ? "pt-6" : ""} text-[13px] leading-relaxed font-mono whitespace-pre ${
          isDark ? "text-zinc-100" : "text-[#525252] dark:text-[var(--text-1)]"
        }`}
      >
        {code}
      </pre>
    </div>
  );
}

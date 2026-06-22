"use client";

/**
 * Pagination — V4「居中信息胶囊 + 双侧大按钮 + 跳转」分页组件。
 *
 * 视觉:
 * - 左右两个白胶囊按钮(上一页 / 下一页)
 * - 中央黑色胶囊「第 X 页 / 共 N 页」
 * - 右侧白胶囊跳转输入框「跳转到 [N] Go →」
 *
 * 单页时不渲染。
 */

import { useEffect, useState } from "react";

interface Props {
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
  className?: string;
}

export function Pagination({ page, totalPages, onChange, className = "" }: Props) {
  const [jump, setJump] = useState(String(page));

  useEffect(() => {
    setJump(String(page));
  }, [page]);

  const canPrev = page > 1;
  const canNext = page < totalPages;

  const goPrev = () => canPrev && onChange(page - 1);
  const goNext = () => canNext && onChange(page + 1);
  const goJump = () => {
    const n = parseInt(jump, 10);
    if (!Number.isFinite(n) || n < 1) {
      setJump(String(page));
      return;
    }
    onChange(Math.min(totalPages, n));
  };

  const navBtn =
    "inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-[13px] font-medium text-[var(--text-1)] " +
    "bg-[var(--bg-surface)] shadow-[0_1px_2px_rgba(0,0,0,0.04),0_6px_20px_-6px_rgba(0,0,0,0.08),0_0_0_1px_rgba(0,0,0,0.04)] " +
    "transition-colors hover:bg-[var(--bg-muted)] disabled:opacity-40 disabled:cursor-not-allowed";

  return (
    <div
      className={`flex flex-wrap items-center justify-center gap-3 mt-8 ${className}`}
      role="navigation"
      aria-label="分页"
    >
      {/* 上一页 */}
      <button className={navBtn} onClick={goPrev} disabled={!canPrev} aria-label="上一页">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
          <path d="M15 18l-6-6 6-6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        上一页
      </button>

      {/* 居中信息黑胶囊 */}
      <div
        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#0F0F0F] text-[#FAF6F0] text-[13px] font-semibold tabular-nums shadow-[0_1px_2px_rgba(0,0,0,0.1),0_8px_24px_-8px_rgba(0,0,0,0.25)]"
      >
        第 <b>{page}</b> 页 <span className="font-medium">/ 共 {totalPages} 页</span>
      </div>

      {/* 下一页 */}
      <button className={navBtn} onClick={goNext} disabled={!canNext} aria-label="下一页">
        下一页
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
          <path d="M9 18l6-6-6-6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {/* 跳转输入 */}
      <div className="inline-flex items-center gap-2 pl-3 pr-1.5 py-1.5 rounded-full bg-[var(--bg-surface)] shadow-[0_1px_2px_rgba(0,0,0,0.04),0_6px_20px_-6px_rgba(0,0,0,0.08),0_0_0_1px_rgba(0,0,0,0.04)] text-[12.5px] text-[var(--text-3)]">
        跳转到
        <input
          type="text"
          inputMode="numeric"
          value={jump}
          onChange={(e) => setJump(e.target.value.replace(/[^0-9]/g, ""))}
          onKeyDown={(e) => {
            if (e.key === "Enter") goJump();
          }}
          className="w-10 h-7 rounded-full bg-[var(--bg-muted)] text-center text-[12.5px] text-[var(--text-0)] font-semibold outline-none tabular-nums"
          aria-label="跳转到第几页"
        />
        <button
          type="button"
          onClick={goJump}
          className="px-2 py-1 text-[12px] font-semibold text-[var(--accent)] rounded-md hover:bg-[var(--bg-muted)]"
        >
          Go →
        </button>
      </div>
    </div>
  );
}

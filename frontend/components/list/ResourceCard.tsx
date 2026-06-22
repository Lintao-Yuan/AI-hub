/**
 * ResourceCard — aitmpl.com/plugins 风格的资源网格卡片(精确还原)。
 *
 * 关键设计要素(从 aitmpl 实测提取):
 *   - 卡片:p-6 rounded-2xl,1px 边框,微妙双层阴影,hover 渐变叠加
 *   - 左上字母方块:w-12 h-12,渐变 #COLOR18→#COLOR08,1.5px #COLOR30 边,文字 #COLOR
 *   - 标题 text-[15px] font-bold,作者 text-[12px] tertiary
 *   - 右上 stat chip:渐变背景 + emoji icon + 数字,11px font-semibold
 *   - 描述 text-[13px] line-clamp-2,leading-[1.6]
 *   - tag chips:每种 tag 一种鲜艳色,10px font-semibold,渐变背景 + 边框
 */

import Link from "next/link";
import type { ReactNode } from "react";

import { stripMarkdown } from "@/lib/stripMarkdown";

interface ResourceCardProps {
  href: string;
  letter: string;
  iconUrl?: string | null;
  title: string;
  /** 小号副标题(英文 slug),始终在 title 下方展示 */
  subtitle?: string;
  badge?: ReactNode;
  authorName?: string | null;
  description?: string | null;
  /** 右上角统计 chip(如 "1.2k 次安装") */
  stat?: ReactNode;
  /** 底部 chip 列表(分类 / tag) */
  chips?: ReactNode;
  /** 主题色 hex(用作字母方块 / hover overlay 锚色)。不传则按 title hash 自动分配 */
  accentHex?: string;
}

const DEFAULT_ACCENT = "#6366F1"; // indigo

export function ResourceCard({
  href,
  letter,
  iconUrl,
  title,
  subtitle,
  badge,
  authorName,
  description,
  stat,
  chips,
  accentHex,
}: ResourceCardProps) {
  const accent = accentHex ?? hashColor(title || letter);
  return (
    <Link
      href={href}
      className="group relative flex flex-col p-6 rounded-2xl border border-[var(--border)] bg-[var(--bg-surface)] transition-all duration-300 cursor-pointer no-underline shadow-[0_1px_3px_rgba(0,0,0,0.04),0_1px_2px_rgba(0,0,0,0.04)] hover:shadow-[0_8px_28px_rgba(99,102,241,0.10)] hover:-translate-y-0.5 hover:border-[var(--border-accent)] h-full"
    >
      {/* hover 渐变叠加层 */}
      <div
        className="absolute inset-0 rounded-2xl opacity-0 group-hover:opacity-100 transition-opacity duration-300 pointer-events-none"
        style={{
          background: `linear-gradient(135deg, ${accent}14 0%, ${accent}00 60%)`,
        }}
      />

      {/* 头部:字母方块 + 标题/作者 + stat chip */}
      <div className="relative z-10 flex items-start gap-4 mb-4">
        <div
          className="w-12 h-12 rounded-xl flex items-center justify-center shrink-0 transition-transform duration-300 group-hover:scale-110 group-hover:rotate-3 text-[22px] font-bold select-none overflow-hidden"
          style={
            iconUrl
              ? { background: "var(--bg-muted)" }
              : {
                  background: `linear-gradient(135deg, ${accent}22 0%, ${accent}10 100%)`,
                  border: `1px solid ${accent}38`,
                  color: `${accent}F0`,
                }
          }
        >
          {iconUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={iconUrl} alt={title} className="w-full h-full object-cover" />
          ) : (
            letter.toUpperCase()
          )}
        </div>
        <div className="min-w-0 flex-1">
          <h3
            className="text-[15px] font-bold leading-tight text-[var(--text-0)] truncate"
            title={title}
          >
            {title}
          </h3>
          {subtitle && (
            <p
              className="text-[11px] font-mono text-[var(--text-3)] truncate mt-0.5"
              title={subtitle}
            >
              {subtitle}
            </p>
          )}
          <div className="flex items-center gap-2 mt-0.5 min-w-0">
            {badge}
            {authorName && (
              <p className="text-[12px] text-[var(--text-3)] truncate">
                by {authorName}
              </p>
            )}
          </div>
        </div>
        {stat && (
          <span className="shrink-0 text-[11px] font-medium px-2 py-1 rounded-full flex items-center gap-1 text-[var(--text-3)]">
            {stat}
          </span>
        )}
      </div>

      {/* 描述 */}
      <p
        className="relative z-10 text-[13px] line-clamp-2 mb-4 flex-1 text-[var(--text-2)]"
        style={{ lineHeight: 1.6 }}
      >
        {stripMarkdown(description) || "暂无描述"}
      </p>

      {/* tag chips */}
      {chips && (
        <div className="relative z-10 flex items-center gap-1.5 flex-wrap mt-auto">
          {chips}
        </div>
      )}
    </Link>
  );
}

/**
 * 资源卡片 tag chip(多色板)。颜色随 name hash 选,稳定。
 *
 * aitmpl 风:rounded-full,10px font-semibold,px-2.5 py-1,
 * 背景 #COLOR12,文字 #COLOR,边框 #COLOR25。
 */
const TAG_PALETTE = [
  "#F59E0B", // amber
  "#3B82F6", // blue
  "#10B981", // emerald
  "#EC4899", // pink
  "#8B5CF6", // violet
  "#EF4444", // red
  "#06B6D4", // cyan
  "#F97316", // orange
];

function hashColor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  return TAG_PALETTE[Math.abs(h) % TAG_PALETTE.length];
}

export function TagChip({ label }: { label: string }) {
  const c = hashColor(label);
  return (
    <span
      className="text-[10px] font-semibold px-2.5 py-1 rounded-full border whitespace-nowrap"
      style={{
        background: `${c}14`,
        color: c,
        borderColor: `${c}40`,
      }}
    >
      {label}
    </span>
  );
}

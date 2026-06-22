import Link from "next/link";
import { Badge } from "@/components/ui/Badge";
import type { Skill } from "@/lib/types";

const iconColors = [
  { bg: "bg-blue-100 dark:bg-blue-900/20", text: "text-blue-700 dark:text-blue-400" },
  { bg: "bg-emerald-100 dark:bg-emerald-900/20", text: "text-emerald-700 dark:text-emerald-400" },
  { bg: "bg-violet-100 dark:bg-violet-900/20", text: "text-violet-700 dark:text-violet-400" },
  { bg: "bg-orange-100 dark:bg-orange-900/20", text: "text-orange-700 dark:text-orange-400" },
  { bg: "bg-pink-100 dark:bg-pink-900/20", text: "text-pink-700 dark:text-pink-400" },
  { bg: "bg-teal-100 dark:bg-teal-900/20", text: "text-teal-700 dark:text-teal-400" },
];

export function SkillRow({ skill, index }: { skill: Skill; index: number }) {
  const color = iconColors[index % iconColors.length];
  const initial = skill.display_name.charAt(0).toUpperCase();

  return (
    <Link
      href={`/skills/${skill.name}`}
      className="grid grid-cols-[44px_1fr_auto_100px_80px] items-center gap-4 py-4 border-b border-[var(--divider)] hover:bg-[var(--bg-hover)] hover:-mx-3 hover:px-3 hover:rounded-lg transition-all cursor-pointer group"
    >
      <div className={`w-11 h-11 rounded-xl flex items-center justify-center text-lg font-semibold ${color.bg} ${color.text}`}>
        {initial}
      </div>
      <div className="min-w-0">
        <div className="text-[15px] font-semibold text-[var(--text-0)] mb-0.5">{skill.display_name}</div>
        <div className="text-[13px] text-[var(--text-2)] font-light truncate">{skill.description_zh || skill.description || "暂无描述"}</div>
      </div>
      <div className="hidden md:flex gap-1.5">
        {skill.tags.slice(0, 2).map((tag) => (
          <Badge key={tag}>{tag}</Badge>
        ))}
      </div>
      <div className="text-[13px] text-[var(--stat-text)] text-right hidden md:block">
        {skill.install_count.toLocaleString()} 次安装
      </div>
      <button className="text-[12.5px] font-medium py-1.5 px-4 rounded-lg border border-[var(--border)] text-[var(--text-1)] bg-transparent hover:bg-[var(--accent)] hover:text-[var(--accent-text)] hover:border-[var(--accent)] transition-all text-center">
        安装
      </button>
    </Link>
  );
}

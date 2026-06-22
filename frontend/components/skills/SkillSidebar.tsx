import { Badge } from "@/components/ui/Badge";
import { GITHUB_REPO, GITHUB_BRANCH } from "@/lib/config";
import type { Skill } from "@/lib/types";

interface SkillSidebarProps {
  skill: Skill;
}

export function SkillSidebar({ skill }: SkillSidebarProps) {
  const githubUrl = skill.github_path
    ? `https://github.com/${GITHUB_REPO}/tree/${GITHUB_BRANCH}/${skill.github_path}`
    : null;

  return (
    <aside className="space-y-6">
      {/* Install Count */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border)] rounded-xl p-5">
        <p className="text-xs uppercase tracking-wider text-[var(--text-3)] font-mono font-medium mb-2">安装量</p>
        <p className="text-3xl font-bold text-[var(--text-0)] tracking-tight">
          {skill.install_count.toLocaleString()}
        </p>
      </div>

      {/* Repository */}
      {githubUrl && (
        <div className="bg-[var(--bg-surface)] border border-[var(--border)] rounded-xl p-5">
          <p className="text-xs uppercase tracking-wider text-[var(--text-3)] font-mono font-medium mb-2">仓库</p>
          <a
            href={githubUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm text-[var(--accent)] hover:underline break-all"
          >
            {GITHUB_REPO.split("/")[1]}/{skill.github_path}
          </a>
        </div>
      )}

      {/* First Seen */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border)] rounded-xl p-5">
        <p className="text-xs uppercase tracking-wider text-[var(--text-3)] font-mono font-medium mb-2">首次收录</p>
        <p className="text-sm font-medium text-[var(--text-1)]">
          {new Date(skill.created_at).toLocaleDateString("zh-CN", { year: "numeric", month: "long", day: "numeric" })}
        </p>
      </div>

      {/* Last Updated */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border)] rounded-xl p-5">
        <p className="text-xs uppercase tracking-wider text-[var(--text-3)] font-mono font-medium mb-2">最近更新</p>
        <p className="text-sm font-medium text-[var(--text-1)]">
          {new Date(skill.updated_at).toLocaleDateString("zh-CN", { year: "numeric", month: "long", day: "numeric" })}
        </p>
      </div>

      {/* Tags */}
      {skill.tags.length > 0 && (
        <div className="bg-[var(--bg-surface)] border border-[var(--border)] rounded-xl p-5">
          <p className="text-xs uppercase tracking-wider text-[var(--text-3)] font-mono font-medium mb-3">标签</p>
          <div className="flex flex-wrap gap-2">
            {skill.tags.map((tag) => (
              <Badge key={tag}>{tag}</Badge>
            ))}
          </div>
        </div>
      )}

      {/* Status */}
      <div className="bg-[var(--bg-surface)] border border-[var(--border)] rounded-xl p-5">
        <p className="text-xs uppercase tracking-wider text-[var(--text-3)] font-mono font-medium mb-2">状态</p>
        <Badge variant={skill.status === "published" ? "success" : "default"}>
          {skill.status === "published" ? "已发布" : skill.status === "draft" ? "草稿" : skill.status}
        </Badge>
      </div>
    </aside>
  );
}

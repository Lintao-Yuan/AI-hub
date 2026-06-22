interface FeaturedSkill {
  name: string;
  badge: string;
  description: string;
  description_zh?: string;
}

const featured: FeaturedSkill[] = [
  { name: "lark-doc", badge: "精选推荐", description: "最全面的飞书文档 Skill。创建、编辑、搜索和管理云文档，完整支持 Markdown。" },
  { name: "frontend-design", badge: "热门", description: "创建独特的、生产级别的前端界面，告别千篇一律的 AI 风格。" },
  { name: "agent-reach", badge: "最新", description: "让你的 AI Agent 纵览全网。17 个平台，零配置即用。" },
];

export function FeaturedBento() {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-12">
      {/* Large card */}
      <div className="md:col-span-2 relative overflow-hidden rounded-2xl p-8 bg-[var(--bg-muted)] dark:bg-gradient-to-br dark:from-[#1C1917] dark:to-[#292524] border border-[var(--border)] dark:border-transparent">
        <div className="absolute top-[-50%] right-[-20%] w-[300px] h-[300px] bg-[radial-gradient(circle,rgba(220,38,38,0.06),transparent_70%)] dark:bg-[radial-gradient(circle,rgba(239,68,68,0.12),transparent_70%)] pointer-events-none" />
        <div className="relative z-10">
          <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--accent)] mb-3 block">{featured[0].badge}</span>
          <h3 className="font-display text-[32px] mb-2 leading-tight text-[var(--text-0)]">{featured[0].name}</h3>
          <p className="text-sm text-[var(--text-2)] font-light leading-relaxed max-w-[600px] mb-4">{featured[0].description}</p>
          <div className="inline-flex items-center gap-2 font-mono text-[13px] bg-[var(--code-bg)] dark:bg-white/[0.08] border border-[var(--border)] dark:border-transparent px-3.5 py-2 rounded-lg text-[var(--text-2)] dark:text-white/70">
            <span className="text-[var(--accent)]">npx hubhct</span> add {featured[0].name}
          </div>
        </div>
      </div>

      {/* Small cards */}
      {featured.slice(1).map((skill) => (
        <div key={skill.name} className="relative overflow-hidden rounded-2xl p-7 bg-[var(--bg-muted)] dark:bg-gradient-to-br dark:from-[#1C1917] dark:to-[#0A0908] border border-[var(--border)] dark:border-transparent">
          <div className="absolute top-[-40%] right-[-15%] w-[200px] h-[200px] bg-[radial-gradient(circle,rgba(220,38,38,0.05),transparent_70%)] dark:bg-[radial-gradient(circle,rgba(239,68,68,0.1),transparent_70%)] pointer-events-none" />
          <div className="relative z-10">
            <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[var(--accent)] mb-3 block">{skill.badge}</span>
            <h3 className="font-display text-[24px] mb-2 leading-tight text-[var(--text-0)]">{skill.name}</h3>
            <p className="text-sm text-[var(--text-2)] font-light leading-relaxed mb-4">{skill.description_zh || skill.description}</p>
            <div className="inline-flex items-center gap-2 font-mono text-[13px] bg-[var(--code-bg)] dark:bg-white/[0.08] border border-[var(--border)] dark:border-transparent px-3.5 py-2 rounded-lg text-[var(--text-2)] dark:text-white/70">
              <span className="text-[var(--accent)]">npx hubhct</span> add {skill.name}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

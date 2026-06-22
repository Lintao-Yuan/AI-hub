"use client";

import { useEffect, useState, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Link from "next/link";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { Skill, SkillListResponse, Mcp, McpListResponse, Plugin, PluginListResponse } from "@/lib/types";
import { CategoryBadge } from "@/components/ui/CategoryBadge";

type ResourceTab = "skills" | "mcp" | "plugins";
type SubTab = "installed" | "published" | "favorites";

const STATUS_COLORS: Record<string, string> = {
  draft: "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400",
  pending_review: "bg-yellow-100 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-400",
  published: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400",
  rejected: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
};

const STATUS_LABELS: Record<string, string> = {
  draft: "草稿",
  pending_review: "待审核",
  published: "已发布",
  rejected: "已拒绝",
};

function copyToClipboard(text: string) {
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).catch(() => {});
  }
}

function MeContent() {
  const params = useSearchParams();
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();

  const tab = (params.get("tab") as ResourceTab) || "skills";
  const sub = (params.get("sub") as SubTab) || "installed";

  const setTab = (t: ResourceTab) => router.push(`/me?tab=${t}`);
  const setSub = (s: SubTab) => router.push(`/me?tab=${tab}&sub=${s}`);

  // Auth gate — 未登录不展示任何资源,避免信息泄露
  if (authLoading) {
    return (
      <div className="max-w-[900px] mx-auto px-6 md:px-10 py-12 text-[var(--text-3)]">
        加载中...
      </div>
    );
  }
  if (!user) {
    return (
      <div className="max-w-[900px] mx-auto px-6 md:px-10 py-12">
        <h1 className="font-display text-[36px] text-[var(--text-0)] mb-2">我的</h1>
        <p className="text-[var(--text-2)] font-light mb-6">管理你安装、发布和收藏的资源。</p>
        <div className="text-center py-16 border border-dashed border-[var(--border)] rounded-2xl">
          <p className="text-[var(--text-2)] mb-4">请先登录后查看你的资源</p>
          <Link
            href="/auth/login"
            className="inline-block px-5 py-2 rounded-lg bg-[var(--accent)] text-white text-sm font-medium hover:opacity-90 transition-opacity"
          >
            前往登录
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[900px] mx-auto px-6 md:px-10 py-12">
      <div className="flex items-start justify-between mb-2">
        <h1 className="font-display text-[36px] text-[var(--text-0)]">我的</h1>
        <Link
          href="/profile?tab=preferences"
          className="text-sm text-[var(--text-3)] hover:text-[var(--text-1)] inline-flex items-center gap-1 mt-3"
        >
          ⚙️ 设置
        </Link>
      </div>
      <p className="text-[var(--text-2)] font-light mb-6">管理你安装、发布和收藏的资源。</p>

      {/* Outer tabs: resource type */}
      <div className="flex gap-1 mb-8 p-1 bg-[var(--bg-muted)] rounded-lg w-fit">
        {[
          { key: "skills" as ResourceTab, label: "Skills" },
          { key: "mcp" as ResourceTab, label: "MCP" },
          { key: "plugins" as ResourceTab, label: "Plugin" },
        ].map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors flex items-center gap-1.5 ${
              tab === t.key
                ? "bg-[var(--bg-surface)] text-[var(--text-0)] shadow-sm"
                : "text-[var(--text-2)] hover:text-[var(--text-0)]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "skills" && <SkillsMe sub={sub} setSub={setSub} userId={user?.id} />}
      {tab === "mcp" && <McpMe sub={sub} setSub={setSub} userId={user?.id} />}
      {tab === "plugins" && <PluginMe sub={sub} setSub={setSub} userId={user?.id} />}
    </div>
  );
}

function SubTabs({ active, onChange, hasPublished = true, hasFavorites = true }: { active: SubTab; onChange: (s: SubTab) => void; hasPublished?: boolean; hasFavorites?: boolean }) {
  const tabs = [
    { key: "installed" as SubTab, label: "已安装" },
    ...(hasPublished ? [{ key: "published" as SubTab, label: "我发布的" }] : []),
    ...(hasFavorites ? [{ key: "favorites" as SubTab, label: "收藏" }] : []),
  ];
  return (
    <div className="flex gap-2 mb-6 border-b border-[var(--border)] pb-0">
      {tabs.map((t) => (
        <button
          key={t.key}
          onClick={() => onChange(t.key)}
          className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors -mb-px ${
            active === t.key
              ? "border-[var(--accent)] text-[var(--accent)]"
              : "border-transparent text-[var(--text-2)] hover:text-[var(--text-1)]"
          }`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

function SkillsMe({ sub, setSub, userId }: { sub: SubTab; setSub: (s: SubTab) => void; userId?: number }) {
  const [installed, setInstalled] = useState<Skill[]>([]);
  const [published, setPublished] = useState<Skill[]>([]);
  const [favorites, setFavorites] = useState<Skill[]>([]);
  const [loading, setLoading] = useState(true);
  const [uninstallTarget, setUninstallTarget] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    if (sub === "installed") {
      api.get<SkillListResponse>("/api/me/installed-skills")
        .then((d) => setInstalled(d.items)).catch(() => setInstalled([]))
        .finally(() => setLoading(false));
    } else if (sub === "published") {
      if (!userId) { setLoading(false); return; }
      api.get<SkillListResponse>("/api/me/published?page_size=100")
        .then((d) => setPublished(d.items)).catch(() => setPublished([]))
        .finally(() => setLoading(false));
    } else if (sub === "favorites") {
      api.get<SkillListResponse>("/api/me/stars?page_size=100")
        .then((d) => setFavorites(d.items)).catch(() => setFavorites([]))
        .finally(() => setLoading(false));
    }
  }, [sub, userId]);

  return (
    <>
      <SubTabs active={sub} onChange={setSub} />

      {sub === "installed" && (
        <ResourceList
          loading={loading}
          items={installed}
          empty={{ msg: "尚未安装任何 Skill", linkHref: "/skills", linkLabel: "浏览 Skill →" }}
          renderRow={(s) => (
            <ResourceRow
              key={s.id}
              href={`/skills/${s.name}`}
              title={s.display_name}
              description={s.description || ""}
              right={
                <button
                  onClick={(e) => { e.preventDefault(); setUninstallTarget(s.name); }}
                  className="px-3 py-1.5 text-xs font-medium border border-[var(--border)] text-[var(--text-2)] rounded-lg hover:border-red-300 hover:text-red-600 transition-colors"
                >
                  卸载
                </button>
              }
            />
          )}
        />
      )}

      {sub === "published" && (
        <>
          {loading ? (
            <SkeletonRows />
          ) : published.length === 0 ? (
            <Empty msg="你还没有发布任何 Skill" linkHref="/publish" linkLabel="发布第一个 Skill →" />
          ) : (
            <div className="border border-[var(--border)] rounded-xl overflow-hidden">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-[var(--bg-muted)]">
                    <th className="text-left px-4 py-3 font-medium text-[var(--text-2)]">名称</th>
                    <th className="text-left px-4 py-3 font-medium text-[var(--text-2)]">状态</th>
                    <th className="text-left px-4 py-3 font-medium text-[var(--text-2)]">安装量</th>
                    <th className="text-left px-4 py-3 font-medium text-[var(--text-2)]">更新时间</th>
                  </tr>
                </thead>
                <tbody>
                  {published.map((s) => (
                    <tr key={s.id} className="border-t border-[var(--divider)] hover:bg-[var(--bg-hover)]">
                      <td className="px-4 py-3">
                        <Link href={`/skills/${s.name}`} className="font-medium text-[var(--text-0)] hover:underline">
                          {s.display_name}
                        </Link>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-block px-2 py-0.5 text-xs font-medium rounded-full ${STATUS_COLORS[s.status] || STATUS_COLORS.draft}`}>
                          {STATUS_LABELS[s.status] || s.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-[var(--text-2)]">{s.install_count.toLocaleString()}</td>
                      <td className="px-4 py-3 text-[var(--text-3)]">{new Date(s.updated_at).toLocaleDateString("zh-CN")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {sub === "favorites" && (
        <ResourceList
          loading={loading}
          items={favorites}
          empty={{ msg: "暂无收藏的 Skill", linkHref: "/skills", linkLabel: "去发现喜欢的 Skill →" }}
          renderRow={(s) => (
            <ResourceRow
              key={s.id}
              href={`/skills/${s.name}`}
              title={s.display_name}
              description={s.description || ""}
              right={<span className="text-xs text-[var(--text-3)]">{s.install_count.toLocaleString()} 安装</span>}
            />
          )}
        />
      )}

      {uninstallTarget && (
        <UninstallModal
          name={uninstallTarget}
          cmd={`hctctl skill remove ${uninstallTarget}`}
          onClose={() => setUninstallTarget(null)}
        />
      )}
    </>
  );
}

function McpMe({ sub, setSub, userId }: { sub: SubTab; setSub: (s: SubTab) => void; userId?: number }) {
  const [installed, setInstalled] = useState<Mcp[]>([]);
  const [published, setPublished] = useState<Mcp[]>([]);
  const [favorites, setFavorites] = useState<Mcp[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    if (sub === "installed") {
      api.get<McpListResponse>("/api/me/installed-mcp")
        .then((d) => setInstalled(d.items)).catch(() => setInstalled([]))
        .finally(() => setLoading(false));
    } else if (sub === "published") {
      // Reuse public list + client-side filter by author_id (no backend /api/me/published-mcp endpoint yet)
      api.get<McpListResponse>("/api/mcp?page_size=100")
        .then((d) => setPublished(d.items.filter((m) => m.author_id === userId)))
        .catch(() => setPublished([]))
        .finally(() => setLoading(false));
    } else if (sub === "favorites") {
      api.get<McpListResponse>("/api/me/starred-mcp")
        .then((d) => setFavorites(d.items)).catch(() => setFavorites([]))
        .finally(() => setLoading(false));
    } else {
      setLoading(false);
    }
  }, [sub, userId]);

  return (
    <>
      <SubTabs active={sub} onChange={setSub} />

      {sub === "installed" && (
        <ResourceList
          loading={loading}
          items={installed}
          empty={{ msg: "尚未部署任何 MCP", linkHref: "/mcp", linkLabel: "浏览 MCP →" }}
          renderRow={(m) => (
            <ResourceRow
              key={m.id}
              href={`/mcp/${m.name}`}
              title={m.display_name}
              description={m.description || ""}
              badge={m.spec.server_type.toUpperCase()}
              right={<span className="text-xs text-[var(--text-3)]">{m.install_count} 次部署</span>}
            />
          )}
        />
      )}

      {sub === "published" && (
        <ResourceList
          loading={loading}
          items={published}
          empty={{ msg: "你还没有创建任何 MCP", linkHref: "/admin/mcp/new", linkLabel: "新增 MCP →" }}
          renderRow={(m) => (
            <ResourceRow
              key={m.id}
              href={`/mcp/${m.name}`}
              title={m.display_name}
              description={m.description || ""}
              badge={m.spec.server_type.toUpperCase()}
              right={<span className="text-xs text-[var(--text-3)]">{m.install_count} 次部署</span>}
            />
          )}
        />
      )}

      {sub === "favorites" && (
        <ResourceList
          loading={loading}
          items={favorites}
          empty={{ msg: "暂无收藏的 MCP", linkHref: "/mcp", linkLabel: "去发现喜欢的 MCP →" }}
          renderRow={(m) => (
            <ResourceRow
              key={m.id}
              href={`/mcp/${m.name}`}
              title={m.display_name}
              description={m.description || ""}
              badge={m.spec.server_type.toUpperCase()}
              right={<span className="text-xs text-[var(--text-3)]">{m.install_count} 次部署</span>}
            />
          )}
        />
      )}
    </>
  );
}

function PluginMe({ sub, setSub, userId }: { sub: SubTab; setSub: (s: SubTab) => void; userId?: number }) {
  const [installed, setInstalled] = useState<Plugin[]>([]);
  const [published, setPublished] = useState<Plugin[]>([]);
  const [favorites, setFavorites] = useState<Plugin[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    if (sub === "installed") {
      api.get<PluginListResponse>("/api/me/installed-plugin")
        .then((d) => setInstalled(d.items)).catch(() => setInstalled([]))
        .finally(() => setLoading(false));
    } else if (sub === "published") {
      api.get<PluginListResponse>("/api/plugin?page_size=100")
        .then((d) => setPublished(d.items.filter((p) => p.author_id === userId)))
        .catch(() => setPublished([]))
        .finally(() => setLoading(false));
    } else if (sub === "favorites") {
      api.get<PluginListResponse>("/api/me/starred-plugin")
        .then((d) => setFavorites(d.items)).catch(() => setFavorites([]))
        .finally(() => setLoading(false));
    } else {
      setLoading(false);
    }
  }, [sub, userId]);

  return (
    <>
      <SubTabs active={sub} onChange={setSub} />

      {sub === "installed" && (
        <ResourceList
          loading={loading}
          items={installed}
          empty={{ msg: "尚未部署任何 Plugin", linkHref: "/plugins", linkLabel: "浏览 Plugins →" }}
          renderRow={(p) => (
            <ResourceRow
              key={p.id}
              href={`/plugins/${p.name}`}
              title={p.display_name}
              description={p.description || ""}
              badge={p.spec.category || undefined}
              right={<span className="text-xs text-[var(--text-3)]">{p.install_count} 次部署</span>}
            />
          )}
        />
      )}

      {sub === "published" && (
        <ResourceList
          loading={loading}
          items={published}
          empty={{ msg: "你还没有创建任何 Plugin", linkHref: "/admin/plugins/new", linkLabel: "新增 Plugin →" }}
          renderRow={(p) => (
            <ResourceRow
              key={p.id}
              href={`/plugins/${p.name}`}
              title={p.display_name}
              description={p.description || ""}
              badge={p.spec.category || undefined}
              right={<span className="text-xs text-[var(--text-3)]">{p.install_count} 次部署</span>}
            />
          )}
        />
      )}

      {sub === "favorites" && (
        <ResourceList
          loading={loading}
          items={favorites}
          empty={{ msg: "暂无收藏的 Plugin", linkHref: "/plugins", linkLabel: "去发现喜欢的 Plugin →" }}
          renderRow={(p) => (
            <ResourceRow
              key={p.id}
              href={`/plugins/${p.name}`}
              title={p.display_name}
              description={p.description || ""}
              badge={p.spec.category || undefined}
              right={<span className="text-xs text-[var(--text-3)]">{p.install_count} 次部署</span>}
            />
          )}
        />
      )}
    </>
  );
}

function ResourceList<T>({ loading, items, empty, renderRow }: {
  loading: boolean;
  items: T[];
  empty: { msg: string; linkHref?: string; linkLabel?: string };
  renderRow: (item: T) => React.ReactNode;
}) {
  if (loading) return <SkeletonRows />;
  if (items.length === 0) return <Empty {...empty} />;
  return <div className="space-y-0">{items.map(renderRow)}</div>;
}

function ResourceRow({ href, title, description, badge, right }: {
  href: string;
  title: string;
  description: string;
  badge?: string;
  right?: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-4 py-5 border-b border-[var(--divider)]">
      <div className="w-11 h-11 rounded-xl bg-[var(--bg-muted)] flex items-center justify-center text-lg font-semibold text-[var(--text-2)] shrink-0">
        {title.charAt(0)}
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <Link href={href} className="text-[15px] font-semibold text-[var(--text-0)] hover:underline">
            {title}
          </Link>
          <CategoryBadge value={badge} size="sm" />
        </div>
        <div className="text-[13px] text-[var(--text-2)] font-light truncate">{description}</div>
      </div>
      {right}
    </div>
  );
}

function SkeletonRows() {
  return (
    <div className="space-y-4">
      {[...Array(4)].map((_, i) => (
        <div key={i} className="flex items-center gap-4 py-4 animate-pulse">
          <div className="w-11 h-11 rounded-xl bg-[var(--bg-muted)]" />
          <div className="flex-1 space-y-2">
            <div className="h-4 w-1/3 bg-[var(--bg-muted)] rounded" />
            <div className="h-3 w-2/3 bg-[var(--bg-muted)] rounded" />
          </div>
        </div>
      ))}
    </div>
  );
}

function Empty({ msg, linkHref, linkLabel }: { msg: string; linkHref?: string; linkLabel?: string }) {
  return (
    <div className="text-center py-16 border border-dashed border-[var(--border)] rounded-2xl">
      <p className="text-[var(--text-2)] mb-2">{msg}</p>
      {linkHref && linkLabel && (
        <Link href={linkHref} className="text-[var(--accent)] text-sm hover:underline">{linkLabel}</Link>
      )}
    </div>
  );
}

function UninstallModal({ name, cmd, onClose }: { name: string; cmd: string; onClose: () => void }) {
  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/40" onClick={onClose} />
      <div className="fixed z-50 top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[480px] max-w-[90vw] bg-[var(--bg-surface)] border border-[var(--border)] rounded-xl shadow-2xl p-6">
        <h3 className="text-lg font-bold text-[var(--text-0)] mb-2">卸载</h3>
        <p className="text-sm text-[var(--text-2)] mb-4">
          在终端执行以下命令卸载 <span className="font-medium text-[var(--text-0)]">{name}</span>:
        </p>
        <div className="bg-[var(--bg-muted)] border border-[var(--border)] rounded-lg px-4 py-3 mb-5">
          <code className="font-mono text-sm text-[var(--text-1)] break-all">{cmd}</code>
        </div>
        <div className="flex gap-3 justify-end">
          <button onClick={onClose} className="px-4 py-2 rounded-lg text-sm font-medium border border-[var(--border)] text-[var(--text-2)] hover:bg-[var(--bg-muted)] transition-colors">关闭</button>
          <button onClick={() => { copyToClipboard(cmd); onClose(); }} className="px-4 py-2 rounded-lg text-sm font-medium bg-indigo-600 text-white hover:bg-indigo-700 transition-colors">复制命令</button>
        </div>
      </div>
    </>
  );
}

export default function MePage() {
  return (
    <Suspense fallback={<div className="max-w-[900px] mx-auto px-6 py-12 text-[var(--text-3)]">加载中...</div>}>
      <MeContent />
    </Suspense>
  );
}

"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { api } from "@/lib/api";

const roleLabels: Record<string, string> = {
  super_admin: "超级管理员",
  admin: "管理员",
  user: "用户",
};

const roleBadgeStyles: Record<string, string> = {
  super_admin: "bg-[var(--accent)] text-white",
  admin: "bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300",
  user: "bg-[var(--bg-muted)] text-[var(--text-2)]",
};

type Tab = "info" | "preferences" | "security" | "stats";
type Theme = "light" | "dark" | "system";
type DefaultIde = "claude-code" | "codex";

const TABS: { key: Tab; label: string }[] = [
  { key: "info", label: "资料" },
  { key: "preferences", label: "偏好" },
  { key: "security", label: "账号安全" },
  { key: "stats", label: "我的统计" },
];

export default function ProfilePage() {
  return (
    <AuthGuard>
      <ProfileBody />
    </AuthGuard>
  );
}

function ProfileBody() {
  const { user } = useAuth();
  const params = useSearchParams();
  const router = useRouter();
  const tab = (params.get("tab") as Tab) || "info";

  const setTab = (t: Tab) => router.push(`/profile?tab=${t}`);

  return (
    <div className="max-w-[860px] mx-auto px-6 md:px-10 py-10">
      {/* Header card */}
      {user && (
        <div className="flex items-center gap-5 mb-8 pb-6 border-b border-[var(--border)]">
          <div className="w-16 h-16 rounded-full overflow-hidden bg-[var(--accent)] flex items-center justify-center text-white text-2xl font-semibold flex-shrink-0">
            {user.avatar_url ? (
              <img src={user.avatar_url} alt={user.name} className="w-full h-full object-cover" />
            ) : (
              user.name.charAt(0)
            )}
          </div>
          <div className="flex-1 min-w-0">
            <h1 className="font-display text-[26px] text-[var(--text-0)] leading-tight truncate">
              {user.name}
            </h1>
            <div className="text-[var(--text-2)] text-sm mt-1 truncate">
              {user.email}
              {user.job_title && (
                <>
                  <span className="mx-1.5 text-[var(--text-3)]">·</span>
                  {user.job_title}
                </>
              )}
            </div>
            <div className="mt-2">
              <span
                className={`inline-block px-2 py-0.5 text-xs font-medium rounded-full ${
                  roleBadgeStyles[user.role] || roleBadgeStyles.user
                }`}
              >
                {roleLabels[user.role] || user.role}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="flex items-center gap-1 mb-6 border-b border-[var(--border)] overflow-x-auto">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`px-4 py-2.5 text-sm font-medium transition-colors border-b-2 -mb-px whitespace-nowrap ${
              tab === t.key
                ? "border-[var(--accent)] text-[var(--accent)]"
                : "border-transparent text-[var(--text-2)] hover:text-[var(--text-0)]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Tab body */}
      {tab === "info" && <InfoTab />}
      {tab === "preferences" && <PreferencesTab />}
      {tab === "security" && <SecurityTab />}
      {tab === "stats" && <StatsTab />}
    </div>
  );
}

/* ─── Info ─── */
function InfoTab() {
  const { user } = useAuth();
  if (!user) return null;
  const rows: { label: string; value: string }[] = [
    { label: "姓名", value: user.name },
    { label: "英文名", value: (user as any).en_name || "—" },
    { label: "邮箱", value: user.email || "—" },
    { label: "角色", value: roleLabels[user.role] || user.role },
    { label: "部门", value: [user.level1_dept_name, user.level2_dept_name, user.department_name].filter((n, i, arr): n is string => !!n && arr.indexOf(n) === i).join(" / ") || "—" },
    { label: "职位", value: user.job_title || "—" },
    {
      label: "加入时间",
      value: user.created_at ? new Date(user.created_at).toLocaleString("zh-CN") : "—",
    },
    {
      label: "最后登录",
      value: user.last_login_at
        ? new Date(user.last_login_at).toLocaleString("zh-CN")
        : "—",
    },
  ];
  return (
    <div className="bg-[var(--bg-surface)] border border-[var(--border)] rounded-xl divide-y divide-[var(--divider)]">
      {rows.map((r) => (
        <div key={r.label} className="flex items-center px-5 py-3.5">
          <span className="w-28 text-sm text-[var(--text-3)]">{r.label}</span>
          <span className="text-sm text-[var(--text-0)] flex-1">{r.value}</span>
        </div>
      ))}
      <div className="px-5 py-3.5 text-xs text-[var(--text-3)]">
        资料来自飞书 OAuth 登录,如需修改请到飞书后台调整后重新登录同步。
      </div>
    </div>
  );
}

/* ─── Preferences ─── */
function PreferencesTab() {
  const [theme, setTheme] = useState<Theme>("system");
  const [defaultIde, setDefaultIde] = useState<DefaultIde>("claude-code");
  const [notifyDeploy, setNotifyDeploy] = useState(true);
  const [notifyReview, setNotifyReview] = useState(true);
  const [saved, setSaved] = useState(false);

  // 飞书评论通知 — 三档,服务端持久化(/api/me/settings/notify),不存 localStorage
  const [commentNotify, setCommentNotify] = useState<{
    notify_comment: boolean;
    notify_reply_me: boolean;
    notify_mentioned: boolean;
  } | null>(null);
  const [commentSaving, setCommentSaving] = useState(false);

  // Load from localStorage
  useEffect(() => {
    try {
      const t = (localStorage.getItem("hub.theme") as Theme) || "system";
      const ide = (localStorage.getItem("hub.defaultIde") as DefaultIde) || "claude-code";
      setTheme(t);
      setDefaultIde(ide);
      setNotifyDeploy(localStorage.getItem("hub.notifyDeploy") !== "false");
      setNotifyReview(localStorage.getItem("hub.notifyReview") !== "false");
    } catch {
      /* ignore */
    }
  }, []);

  // Load comment notify settings from server
  useEffect(() => {
    api
      .get<{ notify_comment: boolean; notify_reply_me: boolean; notify_mentioned: boolean }>(
        "/api/me/settings/notify",
      )
      .then(setCommentNotify)
      .catch(() =>
        setCommentNotify({ notify_comment: true, notify_reply_me: true, notify_mentioned: true }),
      );
  }, []);

  async function toggleCommentNotify(
    field: "notify_comment" | "notify_reply_me" | "notify_mentioned",
  ) {
    if (!commentNotify) return;
    const next = { ...commentNotify, [field]: !commentNotify[field] };
    setCommentNotify(next);
    setCommentSaving(true);
    try {
      await api.patch("/api/me/settings/notify", { [field]: next[field] });
    } catch {
      setCommentNotify(commentNotify); // rollback
    } finally {
      setCommentSaving(false);
    }
  }

  const save = () => {
    try {
      localStorage.setItem("hub.theme", theme);
      localStorage.setItem("hub.defaultIde", defaultIde);
      localStorage.setItem("hub.notifyDeploy", String(notifyDeploy));
      localStorage.setItem("hub.notifyReview", String(notifyReview));
      // Apply theme to <html>
      const root = document.documentElement;
      if (theme === "dark") root.classList.add("dark");
      else if (theme === "light") root.classList.remove("dark");
      else {
        // system
        const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
        root.classList.toggle("dark", prefersDark);
      }
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="space-y-6">
      <SettingsCard title="主题">
        <div className="flex flex-wrap gap-2">
          {(["light", "dark", "system"] as Theme[]).map((t) => (
            <button
              key={t}
              onClick={() => setTheme(t)}
              className={`px-4 py-1.5 rounded-full text-sm font-medium transition-colors ${
                theme === t
                  ? "bg-[var(--accent)] text-white"
                  : "bg-[var(--bg-muted)] text-[var(--text-2)] hover:bg-[var(--bg-subtle)]"
              }`}
            >
              {t === "light" ? "浅色" : t === "dark" ? "深色" : "跟随系统"}
            </button>
          ))}
        </div>
      </SettingsCard>

      <SettingsCard title="默认部署 IDE" hint="点击「部署」按钮时默认勾选哪个 Agent">
        <div className="flex flex-wrap gap-2">
          {(["claude-code", "codex"] as DefaultIde[]).map((i) => (
            <button
              key={i}
              onClick={() => setDefaultIde(i)}
              className={`px-4 py-1.5 rounded-full text-sm font-medium transition-colors ${
                defaultIde === i
                  ? "bg-[var(--accent)] text-white"
                  : "bg-[var(--bg-muted)] text-[var(--text-2)] hover:bg-[var(--bg-subtle)]"
              }`}
            >
              {i === "claude-code" ? "Claude Code" : "Codex"}
            </button>
          ))}
        </div>
      </SettingsCard>

      <SettingsCard title="通知">
        <Toggle
          label="部署完成 / 失败提示"
          hint="网页一键部署时,实时显示成功或超时提示条"
          checked={notifyDeploy}
          onChange={setNotifyDeploy}
        />
        <Toggle
          label="我提交的资源审核状态"
          hint="提交收录后,管理员通过 / 拒绝时通过站内消息提醒"
          checked={notifyReview}
          onChange={setNotifyReview}
        />
      </SettingsCard>

      <SettingsCard
        title="评论通知 (飞书私信)"
        hint="实时同步到服务器,关掉某项后该类别不再推飞书。即便全部关闭,你仍可在评论页查看所有评论。"
      >
        {commentNotify ? (
          <>
            <Toggle
              label="我发布的资源被评论"
              hint="有人在你发布的 skill / mcp / plugin 下评论时,飞书私信通知"
              checked={commentNotify.notify_comment}
              onChange={() => void toggleCommentNotify("notify_comment")}
            />
            <Toggle
              label="有人回复我"
              hint="你的评论被回复时,飞书私信通知"
              checked={commentNotify.notify_reply_me}
              onChange={() => void toggleCommentNotify("notify_reply_me")}
            />
            <Toggle
              label="有人 @ 我"
              hint="评论里被 @ 时,飞书私信通知(优先级最高)"
              checked={commentNotify.notify_mentioned}
              onChange={() => void toggleCommentNotify("notify_mentioned")}
            />
            {commentSaving && (
              <div className="text-xs text-[var(--text-3)]">保存中...</div>
            )}
          </>
        ) : (
          <div className="text-xs text-[var(--text-3)]">加载中...</div>
        )}
      </SettingsCard>

      <div className="flex items-center gap-3">
        <button
          onClick={save}
          className="px-5 py-2 rounded-lg bg-[var(--accent)] text-white text-sm font-medium hover:opacity-90 transition-opacity"
        >
          保存偏好
        </button>
        {saved && <span className="text-sm text-emerald-600 dark:text-emerald-400">已保存 ✓</span>}
        <span className="text-xs text-[var(--text-3)]">
          偏好仅保存在本机浏览器(localStorage),不上传服务器。
        </span>
      </div>
    </div>
  );
}

/* ─── Security ─── */
function SecurityTab() {
  const { user, logout } = useAuth();
  return (
    <div className="space-y-5">
      <SettingsCard title="登录方式">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center text-blue-600 dark:text-blue-400">
            <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 2L2 7l10 5 10-5-10-5zm0 7L2 14l10 5 10-5-10-5z" />
            </svg>
          </div>
          <div className="flex-1">
            <div className="text-sm font-medium text-[var(--text-0)]">飞书 OAuth</div>
            <div className="text-xs text-[var(--text-3)]">
              通过飞书账号 {user?.email || ""} 登录
            </div>
          </div>
          <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400 font-medium">
            已绑定
          </span>
        </div>
      </SettingsCard>

      <SettingsCard
        title="hctctl CLI 凭据"
        hint="本机 ~/.hctctl/credentials.json 中保存的访问凭据"
      >
        <div className="text-sm text-[var(--text-1)] space-y-2">
          <p>登录 hctctl 后,token 会保存在本机:</p>
          <code className="block bg-[var(--code-bg)] text-[var(--text-1)] px-3 py-2 rounded-md text-xs font-mono">
            ~/.hctctl/credentials.json
          </code>
          <p className="text-xs text-[var(--text-3)]">
            如果换了机器或想清除登录态,跑 <code className="font-mono bg-[var(--code-bg)] px-1 py-0.5 rounded">hctctl auth logout</code> 即可。
          </p>
        </div>
      </SettingsCard>

      <SettingsCard title="退出登录">
        <p className="text-sm text-[var(--text-2)] mb-3">
          仅退出当前浏览器会话,不影响其他设备和 hctctl CLI。
        </p>
        <button
          onClick={() => logout()}
          className="px-4 py-1.5 rounded-lg border border-red-300 dark:border-red-800 text-red-600 dark:text-red-400 text-sm font-medium hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
        >
          退出当前会话
        </button>
      </SettingsCard>
    </div>
  );
}

/* ─── Stats ─── */
function StatsTab() {
  const { user } = useAuth();
  const [counts, setCounts] = useState<{ skills: number; mcps: number; plugins: number; published: number } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;
    setLoading(true);
    api
      .get<{ skills: number; mcps: number; plugins: number; published: number }>(
        "/api/me/install-counts",
      )
      .then((data) =>
        setCounts({
          skills: data.skills || 0,
          mcps: data.mcps || 0,
          plugins: data.plugins || 0,
          published: data.published || 0,
        }),
      )
      .catch(() => setCounts({ skills: 0, mcps: 0, plugins: 0, published: 0 }))
      .finally(() => setLoading(false));
  }, [user]);

  const cards = useMemo(
    () => [
      { label: "已安装 Skill", value: counts?.skills, link: "/me?tab=skills", color: "text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-900/20" },
      { label: "已部署 MCP", value: counts?.mcps, link: "/me?tab=mcp", color: "text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/20" },
      { label: "已安装 Plugin", value: counts?.plugins, link: "/me?tab=plugins", color: "text-fuchsia-600 dark:text-fuchsia-400 bg-fuchsia-50 dark:bg-fuchsia-900/20" },
      { label: "我发布的资源", value: counts?.published, link: "/me?tab=skills&sub=published", color: "text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20" },
    ],
    [counts],
  );

  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
      {cards.map((c) => (
        <Link
          key={c.label}
          href={c.link}
          className="bg-[var(--bg-surface)] border border-[var(--border)] rounded-xl p-5 hover:shadow-[var(--card-shadow)] transition-shadow"
        >
          <div className={`w-9 h-9 rounded-lg ${c.color} flex items-center justify-center mb-3`}>
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.6}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 13.5l10.5-11.25L12 10.5h8.25L9.75 21.75 12 13.5H3.75z" />
            </svg>
          </div>
          {loading ? (
            <div className="h-7 w-12 rounded bg-[var(--bg-muted)] animate-pulse mb-1" />
          ) : (
            <div className="text-2xl font-semibold text-[var(--text-0)]">
              {(c.value ?? 0).toLocaleString()}
            </div>
          )}
          <div className="text-xs text-[var(--text-3)] mt-0.5">{c.label}</div>
        </Link>
      ))}
    </div>
  );
}

/* ─── Helpers ─── */
function SettingsCard({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="bg-[var(--bg-surface)] border border-[var(--border)] rounded-xl p-5">
      <h3 className="text-sm font-semibold text-[var(--text-0)] mb-1">{title}</h3>
      {hint && <p className="text-xs text-[var(--text-3)] mb-3">{hint}</p>}
      <div className="mt-3 space-y-3">{children}</div>
    </div>
  );
}

function Toggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex items-start gap-3 cursor-pointer py-1">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-5 w-9 flex-shrink-0 mt-0.5 rounded-full transition-colors ${
          checked ? "bg-[var(--accent)]" : "bg-[var(--bg-muted)]"
        }`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform mt-0.5 ${
            checked ? "translate-x-4" : "translate-x-0.5"
          }`}
        />
      </button>
      <div className="flex-1">
        <div className="text-sm text-[var(--text-0)] font-medium">{label}</div>
        {hint && <div className="text-xs text-[var(--text-3)] mt-0.5">{hint}</div>}
      </div>
    </label>
  );
}

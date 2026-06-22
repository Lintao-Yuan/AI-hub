"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { useToast } from "@/components/ui/Toast";
import { MarkdownTextarea } from "@/components/ui/MarkdownTextarea";
import { api } from "@/lib/api";
import { RESOURCE_CATEGORIES } from "@/lib/categories";

interface ScannedPlugin {
  name: string;
  description: string | null;
  version: string | null;
  plugin_json_path: string;
  dir_path: string;
}

interface ScanResponse {
  repo_owner: string;
  repo_name: string;
  head_sha: string;
  plugins: ScannedPlugin[];
}

interface BundledComponent {
  kind: string;
  name: string;
  description?: string | null;
}

interface PreviewResponse {
  name: string;
  display_name: string;
  description: string | null;
  author: { name?: string; email?: string } | null;
  version: string | null;
  homepage: string | null;
  plugin_json: Record<string, unknown>;
  bundled_components: BundledComponent[];
  git_sha: string;
  source_repo: string;
  source_path: string | null;
}

const CATEGORIES = RESOURCE_CATEGORIES;

interface PreviewPanelProps {
  loading: boolean;
  preview: PreviewResponse | null;
  groupedComponents: Record<string, BundledComponent[]>;
  nameOverride: string;
  setNameOverride: (v: string) => void;
  displayNameZh: string;
  setDisplayNameZh: (v: string) => void;
  descriptionZh: string;
  setDescriptionZh: (v: string) => void;
  category: string;
  setCategory: (v: string) => void;
  visibleDeptIds: number[];
  setVisibleDeptIds: (ids: number[]) => void;
  error: string | null;
  submitting: boolean;
  onSubmit: () => void;
}

function PreviewPanel({
  loading,
  preview,
  groupedComponents,
  nameOverride,
  setNameOverride,
  displayNameZh,
  setDisplayNameZh,
  descriptionZh,
  setDescriptionZh,
  category,
  setCategory,
  visibleDeptIds,
  setVisibleDeptIds,
  error,
  submitting,
  onSubmit,
}: PreviewPanelProps) {
  const [displayNameError, setDisplayNameError] = useState<string | null>(null);
  const validateDisplayName = (v: string): string | null => {
    if (!v.trim()) return "请填写展示名称";
    if (!/[一-龥]/.test(v)) return "展示名称必须包含中文(纯英文不利于团队成员搜索)";
    return null;
  };
  if (loading) {
    return <div className="text-[var(--text-3)] py-8 text-center">加载预览中...</div>;
  }
  if (!preview) return null;

  return (
    <div className="space-y-5">
      <div className="border border-[var(--border)] rounded-lg p-4 bg-[var(--bg-base)]">
        <div className="flex items-center gap-2 mb-1 flex-wrap">
          <h3 className="text-lg font-bold text-[var(--text-0)]">{preview.display_name}</h3>
          {preview.version && (
            <span className="text-xs px-2 py-0.5 rounded bg-[var(--bg-muted)] text-[var(--text-2)]">
              v{preview.version}
            </span>
          )}
        </div>
        <p className="text-sm text-[var(--text-2)]">{preview.description}</p>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-3)]">
          {preview.author?.name && <span>作者: {preview.author.name}</span>}
          <span>
            源: <code>{preview.source_repo}</code>
            {preview.source_path && <code>/{preview.source_path}</code>}
          </span>
          <span>
            SHA: <code>{preview.git_sha.slice(0, 8)}</code>
          </span>
        </div>
      </div>

      {preview.bundled_components.length > 0 && (
        <div>
          <div className="text-sm font-medium text-[var(--text-1)] mb-2">
            包含组件({preview.bundled_components.length} 项)
          </div>
          <div className="space-y-3">
            {Object.entries(groupedComponents).map(([kind, list]) => (
              <div key={kind}>
                <div className="text-xs font-semibold uppercase text-[var(--text-2)] tracking-wide mb-1">
                  {kind} ({list.length})
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {list.map((c, i) => (
                    <code
                      key={`${kind}-${i}`}
                      className="text-xs px-2 py-0.5 rounded bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300"
                    >
                      {c.name}
                    </code>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-sm font-medium text-[var(--text-1)] mb-1">
            展示名称 <span className="text-red-500">*</span>
          </label>
          <input
            required
            value={displayNameZh}
            onChange={(e) => {
              setDisplayNameZh(e.target.value);
              if (displayNameError) setDisplayNameError(validateDisplayName(e.target.value));
            }}
            onBlur={(e) => setDisplayNameError(validateDisplayName(e.target.value))}
            placeholder="请用中文填写"
            className={`w-full px-3 py-2 rounded-lg border bg-[var(--bg-base)] text-sm ${
              displayNameError ? "border-red-400 focus:border-red-500" : "border-[var(--border)]"
            }`}
          />
          {displayNameError ? (
            <p className="text-xs text-red-500 mt-1">{displayNameError}</p>
          ) : (
            <p className="text-xs text-[var(--text-3)] mt-1">⚠️ 必须包含中文,纯英文名会让团队成员搜不到</p>
          )}
        </div>
        <div>
          <label className="block text-sm font-medium text-[var(--text-1)] mb-1">分类</label>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg-base)] text-sm"
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label className="block text-sm font-medium text-[var(--text-1)] mb-1">
          中文描述 <span className="text-red-500">*</span>
        </label>
        <MarkdownTextarea
          value={descriptionZh}
          onChange={setDescriptionZh}
          rows={3}
          required
          placeholder="请用中文一句话说明这个 Plugin 能做什么(支持 Markdown,可加链接、加粗)"
        />
      </div>

      <details className="text-xs text-[var(--text-3)]">
        <summary className="cursor-pointer">高级:自定义 slug(默认用 plugin.json 名)</summary>
        <input
          value={nameOverride}
          onChange={(e) => setNameOverride(e.target.value)}
          className="mt-2 w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg-base)] text-sm font-mono"
        />
      </details>

      {/* 可见范围(自动识别) */}
      <div className="space-y-1">
        <label className="block text-sm font-medium text-[var(--text-1)]">可见范围</label>
        <div className="rounded-lg bg-[var(--bg-muted)] border border-[var(--border)] px-3 py-2.5 text-sm text-[var(--text-2)]">
          📍 自动设置为你的部门(发布人所在 L1/L2/L3 部门),发布后由管理员调整
        </div>
      </div>

      {error && <div className="text-sm text-red-500">{error}</div>}

      <div className="flex gap-3">
        <button
          onClick={onSubmit}
          disabled={submitting}
          className="px-5 py-2 rounded-lg bg-[#6366F1] text-white text-sm font-medium hover:bg-[#5558E6] disabled:opacity-50"
        >
          {submitting ? "提交中..." : "提交收录(进入待审核)"}
        </button>
        <Link
          href="/publish"
          className="px-5 py-2 rounded-lg border border-[var(--border)] text-sm font-medium hover:bg-[var(--bg-hover)]"
        >
          取消
        </Link>
      </div>
    </div>
  );
}

function PublishPluginContent() {
  const router = useRouter();
  const { showToast } = useToast();

  const [githubUrl, setGithubUrl] = useState("");
  const [scanning, setScanning] = useState(false);
  const [scanResult, setScanResult] = useState<ScanResponse | null>(null);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [category, setCategory] = useState<string>(RESOURCE_CATEGORIES[0]);
  const [nameOverride, setNameOverride] = useState("");
  const [displayNameZh, setDisplayNameZh] = useState("");
  const [descriptionZh, setDescriptionZh] = useState("");
  const [visibleDeptIds, setVisibleDeptIds] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setScanResult(null);
    setSelectedPath(null);
    setPreview(null);
    setNameOverride("");
    setDisplayNameZh("");
    setDescriptionZh("");
    setError(null);
  };

  const handleScan = async () => {
    if (!githubUrl.trim()) return;
    setScanning(true);
    setError(null);
    reset();
    try {
      const data = await api.post<ScanResponse>("/api/plugin/scan-github", {
        github_url: githubUrl.trim(),
      });
      setScanResult(data);
      if (data.plugins.length === 1) {
        await loadPreview(data.plugins[0].dir_path);
      }
    } catch (e: any) {
      setError(e.message);
    } finally {
      setScanning(false);
    }
  };

  const loadPreview = async (dirPath: string) => {
    // Toggle off if clicking the same one again
    if (selectedPath === dirPath && preview) {
      setSelectedPath(null);
      setPreview(null);
      return;
    }
    setPreviewLoading(true);
    setSelectedPath(dirPath);
    setPreview(null);
    setError(null);
    try {
      const data = await api.post<PreviewResponse>("/api/plugin/preview-github", {
        github_url: githubUrl.trim(),
        plugin_path: dirPath || null,
      });
      setPreview(data);
      setNameOverride(data.name);
      setDisplayNameZh("");
      setDescriptionZh("");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleSubmit = async () => {
    if (!preview) return;
    if (!displayNameZh.trim()) {
      setError("请填写展示名称(中文)");
      return;
    }
    if (!/[一-龥]/.test(displayNameZh)) {
      setError("展示名称必须包含中文(纯英文不利于团队成员搜索)");
      return;
    }
    if (!descriptionZh.trim()) {
      setError("请填写中文描述");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const submitted = await api.post<{ name: string }>("/api/plugin/submit-github", {
        github_url: githubUrl.trim(),
        plugin_path: selectedPath || null,
        category,
        name_override: nameOverride !== preview.name ? nameOverride : null,
        display_name: displayNameZh.trim(),
        description: descriptionZh.trim(),
        visible_dept_ids: visibleDeptIds,
      });
      router.push(`/publish/result?type=plugin&status=success&name=${encodeURIComponent(submitted.name)}`);
    } catch (e: any) {
      const msg = e?.message || "提交失败";
      setError(msg);
      setSubmitting(false);
      router.push(`/publish/result?type=plugin&status=error&message=${encodeURIComponent(msg)}`);
    }
  };

  const groupedComponents: Record<string, BundledComponent[]> = {};
  if (preview) {
    for (const c of preview.bundled_components) {
      if (!groupedComponents[c.kind]) groupedComponents[c.kind] = [];
      groupedComponents[c.kind].push(c);
    }
  }

  const isMulti = scanResult && scanResult.plugins.length > 1;
  const isSingle = scanResult && scanResult.plugins.length === 1;

  return (
    <main className="max-w-4xl mx-auto px-6 md:px-10 py-10">
      <header className="mb-6">
        <Link
          href="/publish"
          className="text-sm text-[var(--text-3)] hover:text-[var(--text-1)] mb-3 inline-block"
        >
          ← 返回发布页
        </Link>
        <h1 className="font-display text-[36px] text-[var(--text-0)] mb-2">收录 Plugin</h1>
        <p className="text-[var(--text-2)] font-light">
          从 GitHub 仓库收录 Claude Code / Codex Plugin,扫描 <code>.claude-plugin/plugin.json</code>,审核后上架。
        </p>
      </header>

      {/* Step 1: scan */}
      <section className="mb-8 border border-[var(--border)] rounded-2xl bg-[var(--bg-surface)] p-6">
        <h2 className="text-base font-semibold text-[var(--text-0)] mb-3">
          1. 输入 GitHub 仓库
        </h2>
        <div className="flex gap-2">
          <input
            value={githubUrl}
            onChange={(e) => setGithubUrl(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void handleScan()}
            placeholder="https://github.com/obra/superpowers 或 .../tree/main/plugins/code-review"
            className="flex-1 px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg-base)] text-sm font-mono"
          />
          <button
            onClick={() => void handleScan()}
            disabled={scanning || !githubUrl.trim()}
            className="px-5 py-2 rounded-lg bg-[#6366F1] text-white text-sm font-medium hover:bg-[#5558E6] disabled:opacity-50"
          >
            {scanning ? "扫描中..." : "扫描"}
          </button>
        </div>
        <p className="text-xs text-[var(--text-3)] mt-2">
          支持仓库根 URL(自动扫描全部 plugin)和 monorepo 子目录 URL(只看那一个)。
        </p>
      </section>

      {/* Step 2 (multi): pick plugin — preview renders inline below selected one */}
      {isMulti && (
        <section className="mb-8 border border-[var(--border)] rounded-2xl bg-[var(--bg-surface)] p-6">
          <h2 className="text-base font-semibold text-[var(--text-0)] mb-3">
            2. 选择要收录的 plugin(找到 {scanResult!.plugins.length} 个,点一下展开预览)
          </h2>
          <div className="space-y-2">
            {scanResult!.plugins.map((p) => {
              const selected = selectedPath === p.dir_path;
              return (
                <div key={p.dir_path}>
                  <button
                    onClick={() => void loadPreview(p.dir_path)}
                    className={`w-full text-left p-3 rounded-lg border text-sm transition-colors ${
                      selected
                        ? "border-[#6366F1] bg-[#6366F1]/10"
                        : "border-[var(--border)] hover:bg-[var(--bg-hover)]"
                    }`}
                  >
                    <div className="flex items-center gap-2 mb-0.5">
                      <code className="font-mono font-semibold text-[var(--text-0)]">
                        {p.name}
                      </code>
                      {p.version && (
                        <span className="text-xs text-[var(--text-3)]">v{p.version}</span>
                      )}
                      {selected && (
                        <span className="ml-auto text-xs text-[#6366F1]">▼ 展开中</span>
                      )}
                    </div>
                    <div className="text-[13px] text-[var(--text-2)]">
                      {p.description || "(无描述)"}
                    </div>
                    <div className="text-xs text-[var(--text-3)] mt-1 font-mono">
                      {p.dir_path || "<根目录>"}
                    </div>
                  </button>
                  {selected && (
                    <div className="mt-3 mb-2 ml-4 border-l-2 border-[#6366F1]/40 pl-5 py-2">
                      <PreviewPanel
                        loading={previewLoading}
                        preview={preview}
                        groupedComponents={groupedComponents}
                        nameOverride={nameOverride}
                        setNameOverride={setNameOverride}
                        displayNameZh={displayNameZh}
                        setDisplayNameZh={setDisplayNameZh}
                        descriptionZh={descriptionZh}
                        setDescriptionZh={setDescriptionZh}
                        category={category}
                        setCategory={setCategory}
                        visibleDeptIds={visibleDeptIds}
                        setVisibleDeptIds={setVisibleDeptIds}
                        error={error}
                        submitting={submitting}
                        onSubmit={() => void handleSubmit()}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Single-plugin case: preview directly under scan box */}
      {isSingle && (
        <section className="mb-8 border border-[var(--border)] rounded-2xl bg-[var(--bg-surface)] p-6">
          <h2 className="text-base font-semibold text-[var(--text-0)] mb-4">
            2. 预览 + 填表
          </h2>
          <PreviewPanel
            loading={previewLoading}
            preview={preview}
            groupedComponents={groupedComponents}
            nameOverride={nameOverride}
            setNameOverride={setNameOverride}
            displayNameZh={displayNameZh}
            setDisplayNameZh={setDisplayNameZh}
            descriptionZh={descriptionZh}
            setDescriptionZh={setDescriptionZh}
            category={category}
            setCategory={setCategory}
            visibleDeptIds={visibleDeptIds}
            setVisibleDeptIds={setVisibleDeptIds}
            error={error}
            submitting={submitting}
            onSubmit={() => void handleSubmit()}
          />
        </section>
      )}

      {error && !preview && !previewLoading && (
        <div className="border border-red-300 bg-red-50 dark:bg-red-900/10 rounded-lg p-4 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
    </main>
  );
}

export default function PublishPluginPage() {
  return (
    <AuthGuard>
      <PublishPluginContent />
    </AuthGuard>
  );
}

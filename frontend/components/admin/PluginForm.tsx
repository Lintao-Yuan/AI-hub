"use client";

import { useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import Link from "next/link";
import { api } from "@/lib/api";
import { DeptScopeSelector } from "@/components/ui/DeptScopeSelector";
import { MarkdownTextarea } from "@/components/ui/MarkdownTextarea";
import { AuthorPicker } from "@/components/admin/AuthorPicker";
import type { Plugin, PluginSourceType } from "@/lib/types";
import { RESOURCE_CATEGORIES, normaliseCategory } from "@/lib/categories";

export interface PluginFormState {
  name: string;
  display_name: string;
  description: string;
  icon_url: string;
  source_type: PluginSourceType;
  source_repo: string;
  source_path: string;
  git_sha: string;
  ref: string;
  plugin_version: string;
  category: string;
  homepage_url: string;
  note: string;
  visible_dept_ids: number[];
  author_id: number | null;
  author_name: string;
}

export const EMPTY_PLUGIN_FORM: PluginFormState = {
  name: "",
  display_name: "",
  description: "",
  icon_url: "",
  source_type: "github",
  source_repo: "",
  source_path: "",
  git_sha: "",
  ref: "",
  plugin_version: "",
  category: "编码开发",
  homepage_url: "",
  note: "",
  visible_dept_ids: [],
  author_id: null,
  author_name: "",
};

export function pluginToFormState(p: Plugin): PluginFormState {
  return {
    name: p.name,
    display_name: p.display_name,
    description: p.description || "",
    icon_url: p.icon_url || "",
    source_type: p.spec.source_type,
    source_repo: p.spec.source_repo || "",
    source_path: p.spec.source_path || "",
    git_sha: p.spec.git_sha || "",
    ref: p.spec.ref || "",
    plugin_version: p.spec.plugin_version || "",
    category: normaliseCategory(p.spec.category) ?? "编码开发",
    homepage_url: p.spec.homepage_url || "",
    note: p.spec.note || "",
    visible_dept_ids: p.visible_dept_ids ?? [],
    author_id: p.author_id ?? null,
    author_name: p.author_name || "",
  };
}

interface Props {
  mode: "create" | "edit";
  initial: PluginFormState;
  resourceId?: number;
  originalName?: string;
}

const CATEGORIES = RESOURCE_CATEGORIES;

export function PluginForm({ mode, initial, resourceId, originalName }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const fromPublish = pathname.startsWith("/publish");
  const [form, setForm] = useState<PluginFormState>(initial);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const upd = <K extends keyof PluginFormState>(k: K, v: PluginFormState[K]) =>
    setForm((p) => ({ ...p, [k]: v }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!form.display_name.trim()) {
      setError("请填写展示名称(中文)");
      return;
    }
    if (!form.description.trim()) {
      setError("请填写中文描述");
      return;
    }

    if (form.source_type === "github" && form.git_sha) {
      if (form.git_sha.length !== 40 || !/^[0-9a-f]+$/i.test(form.git_sha)) {
        setError("git_sha 必须是 40 字符的十六进制字符串");
        return;
      }
    }
    if (form.source_type === "github" && !form.git_sha) {
      setError("github 来源必须 pin 一个 git_sha (40 字符 hex)");
      return;
    }

    const body: Record<string, unknown> = {
      ...(mode === "create" ? { name: form.name } : {}),
      display_name: form.display_name,
      description: form.description || null,
      icon_url: form.icon_url || null,
      source_type: form.source_type,
      source_repo: form.source_repo || null,
      source_path: form.source_path || null,
      git_sha: form.git_sha || null,
      ref: form.ref || null,
      plugin_version: form.plugin_version || null,
      category: form.category || null,
      homepage_url: form.homepage_url || null,
      note: form.note || null,
      visibility: "public",
      visible_dept_ids: form.visible_dept_ids,
      ...(mode === "create" ? { status: "pending_review" } : {}),
      ...(mode === "edit" && form.author_id !== null ? { author_id: form.author_id } : {}),
    };

    setSubmitting(true);
    try {
      if (mode === "create") {
        const created = await api.post<Plugin>("/api/admin/plugin", body);
        if (fromPublish) {
          router.push(`/publish/result?type=plugin&status=success&name=${encodeURIComponent(created.name)}`);
        } else {
          router.push("/admin/plugins?created=1");
        }
      } else {
        await api.patch(`/api/admin/plugin/${resourceId}`, body);
        router.push("/admin/plugins");
      }
    } catch (e: any) {
      setError(e.message);
      if (mode === "create" && fromPublish) {
        router.push(`/publish/result?type=plugin&status=error&message=${encodeURIComponent(e?.message || "提交失败")}`);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const inputCls =
    "w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg-base)] text-sm";
  const labelCls = "block text-sm font-medium text-[var(--text-1)] mb-1";

  return (
    <div className="max-w-3xl">
      <Link
        href="/admin/plugins"
        className="text-sm text-[var(--text-3)] hover:text-[var(--text-1)] mb-3 inline-block"
      >
        ← 返回 Plugin 列表
      </Link>
      <h1 className="text-2xl font-bold text-[var(--text-0)] mb-6">
        {mode === "create" ? "新增 Plugin" : `编辑 Plugin — ${originalName}`}
      </h1>

      <form onSubmit={submit} className="space-y-5">
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className={labelCls}>名称(英文 ID)</label>
            <input
              required
              disabled={mode === "edit"}
              value={form.name}
              onChange={(e) => upd("name", e.target.value)}
              className={`${inputCls} ${mode === "edit" ? "opacity-60 cursor-not-allowed" : ""}`}
              placeholder="superpowers"
            />
          </div>
          <div>
            <label className={labelCls}>展示名称 <span className="text-red-500">*</span> <span className="text-xs text-[var(--text-3)] font-normal">(必填,请用中文)</span></label>
            <input
              required
              value={form.display_name}
              onChange={(e) => upd("display_name", e.target.value)}
              className={inputCls}
              placeholder="请用中文填写,如:超能技能集"
            />
          </div>
        </div>

        <div>
          <label className={labelCls}>描述 <span className="text-red-500">*</span> <span className="text-xs text-[var(--text-3)] font-normal">(必填,请用中文)</span></label>
          <MarkdownTextarea
            value={form.description}
            onChange={(v) => upd("description", v)}
            rows={3}
            required
            placeholder="请用中文一句话说明这个 Plugin 能做什么(支持 Markdown,可加链接、加粗)"
          />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className={labelCls}>分类</label>
            <select
              value={form.category}
              onChange={(e) => upd("category", e.target.value)}
              className={inputCls}
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelCls}>主页 URL</label>
            <input
              value={form.homepage_url}
              onChange={(e) => upd("homepage_url", e.target.value)}
              className={inputCls}
              placeholder="https://github.com/obra/superpowers"
            />
          </div>
        </div>

        <div>
          <label className={labelCls}>来源类型</label>
          <div className="flex gap-2">
            {(["github", "url", "local"] as PluginSourceType[]).map((t) => (
              <label
                key={t}
                className={`px-3 py-1.5 rounded-lg border text-sm cursor-pointer ${
                  form.source_type === t
                    ? "border-[#6366F1] bg-[#6366F1]/10 text-[#6366F1]"
                    : "border-[var(--border)] text-[var(--text-2)]"
                }`}
              >
                <input
                  type="radio"
                  className="hidden"
                  checked={form.source_type === t}
                  onChange={() => upd("source_type", t)}
                />
                {t.toUpperCase()}
              </label>
            ))}
          </div>
        </div>

        {form.source_type === "github" && (
          <>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className={labelCls}>GitHub 仓库 (owner/repo)</label>
                <input
                  value={form.source_repo}
                  onChange={(e) => upd("source_repo", e.target.value)}
                  className={inputCls}
                  placeholder="obra/superpowers"
                />
              </div>
              <div>
                <label className={labelCls}>子目录(可选,monorepo 时填)</label>
                <input
                  value={form.source_path}
                  onChange={(e) => upd("source_path", e.target.value)}
                  className={inputCls}
                  placeholder="plugins/code-review"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className={labelCls}>
                  Git SHA(40 字符 hex,必填)
                  <span className="text-red-500 ml-1">*</span>
                </label>
                <input
                  required
                  value={form.git_sha}
                  onChange={(e) => upd("git_sha", e.target.value)}
                  className={inputCls}
                  placeholder="10a99348fa9d40c3b5a1894c97cee1c5be4cb2d6"
                />
              </div>
              <div>
                <label className={labelCls}>分支/Tag(可选,做参考)</label>
                <input
                  value={form.ref}
                  onChange={(e) => upd("ref", e.target.value)}
                  className={inputCls}
                  placeholder="main"
                />
              </div>
            </div>
          </>
        )}

        {form.source_type === "url" && (
          <div>
            <label className={labelCls}>URL</label>
            <input
              value={form.source_repo}
              onChange={(e) => upd("source_repo", e.target.value)}
              className={inputCls}
              placeholder="https://example.com/marketplace.json"
            />
          </div>
        )}

        <div>
          <label className={labelCls}>plugin_version(显示用,可选)</label>
          <input
            value={form.plugin_version}
            onChange={(e) => upd("plugin_version", e.target.value)}
            className={inputCls}
            placeholder="0.1.0"
          />
        </div>

        <div>
          <label className={labelCls}>备注 / README (markdown,可选)</label>
          <textarea
            value={form.note}
            onChange={(e) => upd("note", e.target.value)}
            rows={6}
            className={inputCls}
          />
        </div>

        {mode === "edit" && (
          <div>
            <label className={labelCls}>
              作者 <span className="text-xs text-[var(--text-3)] font-normal">(从数据库用户中选择,影响 by @xxx 展示)</span>
            </label>
            <AuthorPicker
              value={form.author_id}
              initialName={form.author_name}
              onChange={(id, name) => setForm((p) => ({ ...p, author_id: id, author_name: name }))}
            />
          </div>
        )}

        <div>
          <label className={labelCls}>
            可见范围 <span className="text-xs text-[var(--text-3)] font-normal">(默认全公司可见,可指定部门)</span>
          </label>
          {mode === "create" ? (
            <div className="rounded-lg bg-[var(--bg-muted)] border border-[var(--border)] px-3 py-2.5 text-sm text-[var(--text-2)]">
              📍 自动设置为你的部门(发布人所在 L1/L2/L3 部门),发布后由管理员调整
            </div>
          ) : (
            <DeptScopeSelector
              value={form.visible_dept_ids}
              onChange={(v) => upd("visible_dept_ids", v)}
            />
          )}
        </div>

        {error && <div className="text-sm text-red-500">{error}</div>}

        <div className="flex gap-3 pt-2">
          <button
            type="submit"
            disabled={submitting}
            className="px-5 py-2 rounded-lg bg-[#6366F1] text-white text-sm font-medium hover:bg-[#5558E6] disabled:opacity-50"
          >
            {submitting ? "提交中..." : mode === "create" ? "创建" : "保存修改"}
          </button>
          <Link
            href="/admin/plugins"
            className="px-5 py-2 rounded-lg border border-[var(--border)] text-sm font-medium hover:bg-[var(--bg-hover)]"
          >
            取消
          </Link>
        </div>
        {mode === "create" && form.source_type === "github" && (
          <p className="text-xs text-[var(--text-3)]">
            提交后,后端会自动从 GitHub 拉取 <code>.claude-plugin/plugin.json</code> + 扫描{" "}
            <code>skills/</code> <code>commands/</code> <code>agents/</code> <code>hooks/</code>{" "}
            <code>.mcp.json</code>。如有更新,可在列表点 🔄 同步重拉。
          </p>
        )}
      </form>
    </div>
  );
}

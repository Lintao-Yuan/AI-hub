"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api, API_BASE } from "@/lib/api";
import { RESOURCE_CATEGORIES, normaliseCategory } from "@/lib/categories";
import { DeptScopeSelector } from "@/components/ui/DeptScopeSelector";
import type { InternalApp } from "@/lib/types";

interface Props {
  /** 编辑模式时传入现有数�?新增�?null */
  initial?: InternalApp | null;
}

export function AppForm({ initial }: Props) {
  const router = useRouter();
  const isEdit = !!initial;
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [iconUploading, setIconUploading] = useState(false);

  const [name, setName] = useState(initial?.name ?? "");
  const [displayName, setDisplayName] = useState(initial?.display_name ?? "");
  const [url, setUrl] = useState(initial?.url ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [descriptionZh, setDescriptionZh] = useState(initial?.description_zh ?? "");
  const [category, setCategory] = useState<string>(
    normaliseCategory(initial?.category ?? null) ?? ""
  );
  const [iconUrl, setIconUrl] = useState<string | null>(initial?.icon_url ?? null);
  const [ownerTeam, setOwnerTeam] = useState(initial?.owner_team ?? "AI 效能小组");
  // is_public 现在由后端根�?visible_dept_ids 自动派生(�?=> true,有�?=> false),
  // 仅作为请�?body 的兜底默认值保留�?
  const isPublic = (initial?.is_public ?? true);
  const [status, setStatus] = useState<"published" | "archived">(
    (initial?.status as any) ?? "published"
  );
  const [changelogNote, setChangelogNote] = useState("");
  const [visibleDeptIds, setVisibleDeptIds] = useState<number[]>(
    initial?.visible_dept_ids ?? []
  );

  const fullIconUrl = (u: string | null): string | null => {
    if (!u) return null;
    if (u.startsWith("http")) return u;
    return `${API_BASE}${u}`;
  };

  const handleUploadIcon = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (f.size > 2 * 1024 * 1024) {
      setError("图片大小不能超过 2MB");
      return;
    }
    setIconUploading(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("file", f);
      const res = await api.upload<{ url: string }>(`/api/admin/apps/upload-icon`, fd);
      setIconUrl(res.url);
    } catch (err: any) {
      setError(err?.message || "图标上传失败");
    } finally {
      setIconUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const submit = async () => {
    setError(null);
    if (!displayName.trim() || !url.trim()) {
      setError("展示名称�?URL 必填");
      return;
    }
    if (!description.trim()) {
      setError("请填写中文描�?一句话简�?卡片显示�?");
      return;
    }
    if (isEdit && !changelogNote.trim()) {
      setError("编辑时必须填本次变更说明(会进入变更记�?");
      return;
    }

    const body: Record<string, unknown> = {
      display_name: displayName.trim(),
      url: url.trim(),
      description: description.trim() || null,
      description_zh: descriptionZh.trim() || null,
      category: category || null,
      icon_url: iconUrl,
      owner_team: ownerTeam.trim() || null,
      is_public: isPublic,
      status,
      visible_dept_ids: visibleDeptIds,
    };
    if (changelogNote.trim()) body.changelog_note = changelogNote.trim();

    setSubmitting(true);
    try {
      if (isEdit) {
        await api.patch(`/api/admin/apps/${initial!.id}`, body);
      } else {
        body.name = name.trim() || `app-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        await api.post(`/api/admin/apps`, body);
      }
      router.push("/admin/apps");
    } catch (e: any) {
      setError(e?.message || "提交失败");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-5">
      {error && (
        <div className="rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 px-4 py-2.5 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <Field label="展示名称(用户看到的标�?请用中文)" required>
        <input
          type="text"
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          placeholder="请用中文填写,�?任务管理系统"
          className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] text-sm"
        />
      </Field>

      <Field label="URL(完整链接,用户点击「打开」时跳转)" required>
        <input
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://example.com/"
          className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] text-sm font-mono"
        />
      </Field>

      <Field label="一句话简�?列表卡片显示,请用中文)" required>
        <input
          type="text"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={500}
          placeholder="请用中文一句话说明,�?团队任务追踪与看板视�?支持飞书同步�?
          className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] text-sm"
        />
      </Field>

      <Field label="详细介绍(支持 Markdown,详情页显�?">
        <textarea
          value={descriptionZh}
          onChange={(e) => setDescriptionZh(e.target.value)}
          rows={6}
          className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] text-sm font-mono"
        />
      </Field>

      <Field label="分类">
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] text-sm"
        >
          <option value="">未分�?/option>
          {RESOURCE_CATEGORIES.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
      </Field>

      <Field label="图标(png / jpg / svg / webp,最�?2MB)" hint="不上传时,卡片会用首字母占�?>
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-xl bg-[var(--bg-muted)] border border-[var(--border)] flex items-center justify-center overflow-hidden flex-shrink-0">
            {iconUrl ? (
              <img src={fullIconUrl(iconUrl)!} alt="icon" className="w-full h-full object-cover" />
            ) : (
              <span className="text-2xl text-[var(--text-3)]">🔗</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={iconUploading}
              className="px-3 py-1.5 rounded-lg border border-[var(--border)] text-sm hover:bg-[var(--bg-muted)] disabled:opacity-50"
            >
              {iconUploading ? "上传中�? : iconUrl ? "更换图标" : "选择图片"}
            </button>
            {iconUrl && (
              <button
                type="button"
                onClick={() => setIconUrl(null)}
                className="px-3 py-1.5 rounded-lg text-sm text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20"
              >
                移除
              </button>
            )}
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif"
              onChange={handleUploadIcon}
              className="hidden"
            />
          </div>
        </div>
      </Field>

      <Field label="负责团队">
        <input
          type="text"
          value={ownerTeam}
          onChange={(e) => setOwnerTeam(e.target.value)}
          className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] text-sm"
        />
      </Field>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Field label="状�?>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as any)}
            className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] text-sm"
          >
            <option value="published">已发�?/option>
            <option value="archived">已下�?/option>
          </select>
        </Field>
      </div>

      <Field label="可见范围">
        <div className="rounded-lg bg-[var(--bg-muted)] border border-[var(--border)] px-3 py-2.5 text-sm text-[var(--text-2)]">
          {!isEdit
            ? "📍 自动设置为你的部�?发布人所�?L1/L2/L3 部门),发布后由管理员调�?
            : "🔒 可见范围由发布人部门决定,创建后不可修�?}
        </div>
      </Field>

      <Field
        label={isEdit ? "本次变更说明(必填)" : "首次发布说明(选填)"}
        hint={isEdit ? "会追加到变更记录,展示给所有用�? : "如填写会作为首条变更记录"}
      >
        <textarea
          value={changelogNote}
          onChange={(e) => setChangelogNote(e.target.value)}
          rows={2}
          placeholder={isEdit ? "更新�?URL 端口" : "首次上线"}
          className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] text-sm"
        />
      </Field>

      <div className="flex items-center gap-3 pt-2">
        <button
          onClick={submit}
          disabled={submitting}
          className="px-5 py-2 rounded-lg bg-[var(--accent)] text-white text-sm font-medium hover:opacity-90 disabled:opacity-50"
        >
          {submitting ? "提交中�? : isEdit ? "保存修改" : "创建应用"}
        </button>
        <button
          onClick={() => router.back()}
          className="px-5 py-2 rounded-lg border border-[var(--border)] text-sm hover:bg-[var(--bg-muted)]"
        >
          取消
        </button>
      </div>
    </div>
  );
}

function Field({
  label,
  required,
  hint,
  children,
}: {
  label: string;
  required?: boolean;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label className="block text-sm font-medium text-[var(--text-1)] mb-1.5">
        {label} {required && <span className="text-red-500">*</span>}
      </label>
      {children}
      {hint && <div className="text-[12px] text-[var(--text-3)] mt-1">{hint}</div>}
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { api } from "@/lib/api";
import { useToast } from "@/components/ui/Toast";
import { DeptScopeSelector } from "@/components/ui/DeptScopeSelector";
import { MarkdownTextarea } from "@/components/ui/MarkdownTextarea";
import { AuthorPicker } from "@/components/admin/AuthorPicker";
import { SkillVersionHistory } from "@/components/admin/SkillVersionHistory";
import type { Skill } from "@/lib/types";
import { RESOURCE_CATEGORIES, normaliseCategory } from "@/lib/categories";

const MAX_DESC_ZH = 300;

export default function AdminSkillEditPage() {
  const params = useParams();
  const router = useRouter();
  const id = Number(params.id);
  const { showToast } = useToast();

  const [skill, setSkill] = useState<Skill | null>(null);
  const [error, setError] = useState<string | null>(null);

  // editable form fields
  const [displayName, setDisplayName] = useState("");
  const [description, setDescription] = useState("");
  const [descriptionZh, setDescriptionZh] = useState("");
  const [category, setCategory] = useState<string>("");
  const [featured, setFeatured] = useState(false);
  const [visibleDeptIds, setVisibleDeptIds] = useState<number[]>([]);
  const [authorId, setAuthorId] = useState<number | null>(null);
  const [authorName, setAuthorName] = useState<string>("");

  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.get<Skill>(`/api/admin/skills/${id}`)
      .then((s) => {
        setSkill(s);
        setDisplayName(s.display_name || "");
        setDescription(s.description || "");
        setDescriptionZh(s.description_zh || "");
        setCategory(normaliseCategory(s.category) ?? "");
        setFeatured(!!s.featured);
        setVisibleDeptIds(s.visible_dept_ids || []);
        setAuthorId(s.author_id ?? null);
        setAuthorName(s.author_name || "");
      })
      .catch((e) => setError(e.message));
  }, [id]);

  const handleSave = async () => {
    if (!displayName.trim()) {
      showToast("请填写展示名称(中文)", "error");
      return;
    }
    if (!descriptionZh.trim()) {
      showToast("请填写中文描述", "error");
      return;
    }
    setSaving(true);
    try {
      await api.patch(`/api/admin/skills/${id}`, {
        display_name: displayName.trim(),
        description: description.trim() || null,
        description_zh: descriptionZh.trim(),
        category: category || null,
        featured,
        visible_dept_ids: visibleDeptIds,
        ...(authorId !== null && authorId !== skill?.author_id ? { author_id: authorId } : {}),
      });
      showToast("保存成功", "success");
      router.push("/admin/skills");
    } catch (e) {
      showToast(e instanceof Error ? e.message : "保存失败", "error");
    } finally {
      setSaving(false);
    }
  };

  if (error) {
    return <div className="max-w-3xl text-red-500 text-sm">{error}</div>;
  }
  if (!skill) {
    return <div className="max-w-3xl text-[var(--text-3)] text-sm">加载中...</div>;
  }

  return (
    <div className="max-w-3xl">
      <div className="mb-6">
        <Link href="/admin/skills" className="text-sm text-[var(--text-3)] hover:text-[var(--accent)]">← 返回 Skill 列表</Link>
        <h1 className="text-xl font-bold text-[var(--text-0)] mt-2">编辑 Skill: <code className="text-base font-mono text-[var(--text-1)]">{skill.name}</code></h1>
        <p className="text-xs text-[var(--text-3)] mt-1">仅修改展示信息;Skill 内容(SKILL.md / 文件树)由发布人通过 publish 流程更新。</p>
      </div>

      <div className="space-y-5 bg-[var(--bg-surface)] border border-[var(--border)] rounded-xl p-6">
        {/* display_name */}
        <div>
          <label className="block text-sm font-medium text-[var(--text-1)] mb-1.5">
            展示名称 <span className="text-red-500">*</span> <span className="text-[var(--text-3)] font-normal">(必填,请用中文,英文/slug 会让团队成员搜索不到)</span>
          </label>
          <input
            type="text"
            required
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="请用中文填写,如:AI 图片生成器"
            className="w-full rounded-lg bg-[var(--bg-muted)] border border-[var(--border)] px-4 py-2.5 text-sm outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]"
          />
        </div>

        {/* description_zh */}
        <div>
          <label className="block text-sm font-medium text-[var(--text-1)] mb-1.5">
            中文描述 <span className="text-red-500">*</span> <span className="text-[var(--text-3)] font-normal">(必填,请用中文,最多 300 字)</span>
          </label>
          <MarkdownTextarea
            value={descriptionZh}
            onChange={(v) => setDescriptionZh(v.slice(0, MAX_DESC_ZH))}
            maxLength={MAX_DESC_ZH}
            rows={4}
            required
            placeholder="请用中文一句话说明这个 Skill 能做什么(给非技术同事看的;支持 Markdown,可加链接、加粗)"
          />
        </div>

        {/* category */}
        <div>
          <label className="block text-sm font-medium text-[var(--text-1)] mb-1.5">分类</label>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="w-full rounded-lg bg-[var(--bg-muted)] border border-[var(--border)] px-4 py-2.5 text-sm outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]"
          >
            <option value="">(未分类)</option>
            {RESOURCE_CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>

        {/* author */}
        <div>
          <label className="block text-sm font-medium text-[var(--text-1)] mb-1.5">
            作者 <span className="text-[var(--text-3)] font-normal">(从数据库用户中选择,影响详情页 by @xxx 展示)</span>
          </label>
          <AuthorPicker
            value={authorId}
            initialName={authorName}
            onChange={(id, name) => { setAuthorId(id); setAuthorName(name); }}
          />
        </div>

        {/* visible_dept_ids */}
        <div>
          <label className="block text-sm font-medium text-[var(--text-1)] mb-2">
            可见范围 <span className="text-[var(--text-3)] font-normal">(默认全公司可见,可指定部门)</span>
          </label>
          <DeptScopeSelector value={visibleDeptIds} onChange={setVisibleDeptIds} />
        </div>

        {/* actions */}
        <div className="pt-2 flex items-center gap-3">
          <button
            onClick={handleSave}
            disabled={saving}
            className="px-5 py-2 rounded-lg bg-[var(--accent)] text-white text-sm font-medium hover:opacity-90 disabled:opacity-50"
          >
            {saving ? "保存中..." : "保存"}
          </button>
          <Link href="/admin/skills" className="px-5 py-2 text-sm text-[var(--text-2)] hover:text-[var(--text-0)]">取消</Link>
        </div>

        {/* version history (rollback / yank) */}
        {skill && (
          <div className="pt-6 border-t border-[var(--border)] mt-2">
            <h2 className="text-base font-medium text-[var(--text-1)] mb-3">版本历史</h2>
            <SkillVersionHistory skillId={skill.id} skillName={skill.name} />
          </div>
        )}
      </div>
    </div>
  );
}

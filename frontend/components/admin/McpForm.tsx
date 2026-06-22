"use client";

import { useState } from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import Link from "next/link";
import { api } from "@/lib/api";
import { DeptScopeSelector } from "@/components/ui/DeptScopeSelector";
import { MarkdownTextarea } from "@/components/ui/MarkdownTextarea";
import { AuthorPicker } from "@/components/admin/AuthorPicker";
import type { Mcp, ServerType, EnvVarSpec, ToolInfo } from "@/lib/types";
import { RESOURCE_CATEGORIES, normaliseCategory } from "@/lib/categories";

export interface McpFormState {
  name: string;
  display_name: string;
  description: string;
  icon_url: string;
  server_type: ServerType;
  command: string;
  args: string;
  url: string;
  headers: string;
  env_required: EnvVarSpec[];
  npm_package: string;
  homepage_url: string;
  available_tools: ToolInfo[];
  note: string;
  category: string;
  visible_dept_ids: number[];
  author_id: number | null;
  author_name: string;
}

export const EMPTY_MCP_FORM: McpFormState = {
  name: "",
  display_name: "",
  description: "",
  icon_url: "",
  server_type: "stdio",
  command: "",
  args: "",
  url: "",
  headers: "",
  env_required: [],
  npm_package: "",
  homepage_url: "",
  available_tools: [],
  note: "",
  category: RESOURCE_CATEGORIES[0],
  visible_dept_ids: [],
  author_id: null,
  author_name: "",
};

export function mcpToFormState(m: Mcp): McpFormState {
  return {
    name: m.name,
    display_name: m.display_name,
    description: m.description || "",
    icon_url: m.icon_url || "",
    server_type: m.spec.server_type,
    command: m.spec.command || "",
    args: (m.spec.args || []).join(","),
    headers: m.spec.headers && Object.keys(m.spec.headers).length ? JSON.stringify(m.spec.headers) : "",
    url: m.spec.url || "",
    env_required: m.spec.env_required || [],
    npm_package: m.spec.npm_package || "",
    homepage_url: m.spec.homepage_url || "",
    available_tools: m.spec.available_tools || [],
    note: m.spec.note || "",
    category: normaliseCategory((m.spec as { category?: string }).category) ?? RESOURCE_CATEGORIES[0],
    visible_dept_ids: m.visible_dept_ids ?? [],
    author_id: m.author_id ?? null,
    author_name: m.author_name || "",
  };
}

interface Props {
  mode: "create" | "edit";
  initial: McpFormState;
  /** edit mode only — the resource id used to PATCH /api/admin/mcp/{id} */
  resourceId?: number;
  /** original name for display in heading (edit mode) */
  originalName?: string;
}

export function McpForm({ mode, initial, resourceId, originalName }: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const fromPublish = searchParams.get("from") === "publish" || pathname.startsWith("/publish");
  const backHref = fromPublish ? "/publish" : "/admin/mcp";
  const backLabel = fromPublish ? "← 返回发布页" : "← 返回 MCP 列表";
  const [form, setForm] = useState<McpFormState>(initial);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [displayNameError, setDisplayNameError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const validateDisplayName = (v: string): string | null => {
    if (!v.trim()) return "请填写展示名称";
    if (mode === "create" && !/[一-龥]/.test(v)) return "展示名称必须包含中文(纯英文不利于团队成员搜索)";
    return null;
  };
  const validateName = (v: string): string | null => {
    const s = v.trim();
    if (!s) return "请填写原始名 / slug";
    if (!/^[a-z0-9][a-z0-9-]*$/.test(s)) return "slug 仅支持小写字母、数字、中划线,且需以字母或数字开头";
    return null;
  };

  const upd = <K extends keyof McpFormState>(k: K, v: McpFormState[K]) =>
    setForm((p) => ({ ...p, [k]: v }));

  const addEnvVar = () =>
    upd("env_required", [...form.env_required, { key: "", label: "", required: true }]);
  const updEnvVar = (i: number, patch: Partial<EnvVarSpec>) =>
    upd("env_required", form.env_required.map((e, idx) => (idx === i ? { ...e, ...patch } : e)));
  const delEnvVar = (i: number) =>
    upd("env_required", form.env_required.filter((_, idx) => idx !== i));

  const addTool = () =>
    upd("available_tools", [...form.available_tools, { name: "", description: "" }]);
  const updTool = (i: number, patch: Partial<ToolInfo>) =>
    upd("available_tools", form.available_tools.map((t, idx) => (idx === i ? { ...t, ...patch } : t)));
  const delTool = (i: number) =>
    upd("available_tools", form.available_tools.filter((_, idx) => idx !== i));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!form.display_name.trim()) {
      setError("请填写展示名称(中文)");
      return;
    }
    if (mode === "create" && !/[一-龥]/.test(form.display_name)) {
      setError("展示名称必须包含中文(纯英文不利于团队成员搜索)");
      return;
    }
    const nameErr = validateName(form.name);
    if (nameErr) {
      setNameError(nameErr);
      setError(nameErr);
      return;
    }
    if (!form.description.trim()) {
      setError("请填写中文描述");
      return;
    }

    let headersObj: Record<string, string> = {};
    if (form.headers.trim()) {
      try {
        headersObj = JSON.parse(form.headers);
      } catch {
        setError("Headers JSON 格式错误");
        return;
      }
    }

    const body = {
      name: form.name.trim(),
      display_name: form.display_name,
      description: form.description || null,
      icon_url: form.icon_url || null,
      server_type: form.server_type,
      command: form.server_type === "stdio" ? form.command || null : null,
      args:
        form.server_type === "stdio"
          ? form.args.split(",").map((s) => s.trim()).filter(Boolean)
          : [],
      url: form.server_type !== "stdio" ? form.url || null : null,
      headers: headersObj,
      env_required: form.env_required.filter((e) => e.key && e.label),
      env_default: {},
      npm_package: form.npm_package || null,
      homepage_url: form.homepage_url || null,
      available_tools: form.available_tools.filter((t) => t.name),
      note: form.note || null,
      category: form.category || null,
      visibility: "public",
      visible_dept_ids: form.visible_dept_ids,
      // create defaults to pending_review (mirrors skills upload flow);
      // edit doesn't touch status (admin uses 上架/下架 buttons in list).
      ...(mode === "create" ? { status: "pending_review" } : {}),
      ...(mode === "edit" && form.author_id !== null ? { author_id: form.author_id } : {}),
    };

    setSubmitting(true);
    try {
      if (mode === "create") {
        const created = await api.post<Mcp>("/api/admin/mcp", body);
        if (fromPublish) {
          router.push(`/publish/result?type=mcp&status=success&name=${encodeURIComponent(created.name)}`);
        } else {
          router.push("/admin/mcp?created=1");
        }
      } else {
        await api.patch(`/api/admin/mcp/${resourceId}`, body);
        router.push("/admin/mcp");
      }
    } catch (e: any) {
      setError(e.message);
      if (mode === "create" && fromPublish) {
        router.push(`/publish/result?type=mcp&status=error&message=${encodeURIComponent(e?.message || "提交失败")}`);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const inputCls = "w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg-base)] text-sm";
  const labelCls = "block text-sm font-medium text-[var(--text-1)] mb-1";

  return (
    <div className="max-w-3xl">
      {!fromPublish && (
        <Link href={backHref} className="text-sm text-[var(--text-3)] hover:text-[var(--text-1)] mb-3 inline-block">
          {backLabel}
        </Link>
      )}
      <h1 className="text-2xl font-bold text-[var(--text-0)] mb-6">
        {mode === "create" ? "新增 MCP Server" : `编辑 MCP — ${originalName}`}
      </h1>

      <form onSubmit={submit} className="space-y-5">
        <div>
          <label className={labelCls}>展示名称 <span className="text-red-500">*</span></label>
          <input
            required
            value={form.display_name}
            onChange={(e) => {
              upd("display_name", e.target.value);
              if (displayNameError) setDisplayNameError(validateDisplayName(e.target.value));
            }}
            onBlur={(e) => setDisplayNameError(validateDisplayName(e.target.value))}
            className={`${inputCls} ${displayNameError ? "border-red-400 focus:border-red-500" : ""}`}
            placeholder="请用中文填写,如:高德地图"
          />
          {displayNameError ? (
            <p className="text-xs text-red-500 mt-1">{displayNameError}</p>
          ) : mode === "create" ? (
            <p className="text-xs text-[var(--text-3)] mt-1">⚠️ 必须包含中文,纯英文名会让团队成员搜不到</p>
          ) : null}
        </div>

        <div>
          <label className={labelCls}>原始名 / slug <span className="text-red-500">*</span></label>
          <input
            required
            value={form.name}
            onChange={(e) => {
              upd("name", e.target.value);
              if (nameError) setNameError(validateName(e.target.value));
            }}
            onBlur={(e) => setNameError(validateName(e.target.value))}
            className={`${inputCls} ${nameError ? "border-red-400 focus:border-red-500" : ""}`}
            placeholder="例如: anysearch"
          />
          {nameError ? (
            <p className="text-xs text-red-500 mt-1">{nameError}</p>
          ) : (
            <p className="text-xs text-[var(--text-3)] mt-1">将用于 URL、安装命令和资源唯一标识。仅支持小写字母、数字、中划线。</p>
          )}
        </div>

        <div>
          <label className={labelCls}>描述 <span className="text-red-500">*</span></label>
          <MarkdownTextarea
            value={form.description}
            onChange={(v) => upd("description", v)}
            rows={3}
            required
            placeholder="请用中文一句话说明这个 MCP 能做什么(支持 Markdown,可加链接、加粗)"
          />
        </div>

        <div>
          <label className={labelCls}>分类</label>
          <select
            value={form.category}
            onChange={(e) => upd("category", e.target.value)}
            className={inputCls}
          >
            {RESOURCE_CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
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
          <label className={labelCls}>Server Type</label>
          <div className="flex gap-2">
            {(["stdio", "http"] as ServerType[]).map((t) => (
              <label
                key={t}
                className={`px-3 py-1.5 rounded-lg border text-sm cursor-pointer ${
                  form.server_type === t
                    ? "border-[#6366F1] bg-[#6366F1]/10 text-[#6366F1]"
                    : "border-[var(--border)] text-[var(--text-2)]"
                }`}
              >
                <input type="radio" className="hidden" checked={form.server_type === t} onChange={() => upd("server_type", t)} />
                {t.toUpperCase()}
              </label>
            ))}
          </div>
        </div>

        {form.server_type === "stdio" ? (
          <>
            <div>
              <label className={labelCls}>Command</label>
              <input value={form.command} onChange={(e) => upd("command", e.target.value)} className={inputCls} placeholder="npx" />
            </div>
            <div>
              <label className={labelCls}>Arguments(逗号分隔)</label>
              <input value={form.args} onChange={(e) => upd("args", e.target.value)} className={inputCls} placeholder="-y,@amap/amap-maps-mcp-server" />
            </div>
          </>
        ) : (
          <>
            <div>
              <label className={labelCls}>URL</label>
              <input value={form.url} onChange={(e) => upd("url", e.target.value)} className={inputCls} placeholder="https://example.com/mcp" />
            </div>
            <div>
              <label className={labelCls}>Headers(JSON 格式,可选)</label>
              <input value={form.headers} onChange={(e) => upd("headers", e.target.value)} className={inputCls} placeholder='{"Authorization": "Bearer xxx"}' />
            </div>
          </>
        )}

        <div>
          <div className="flex items-center justify-between mb-2">
            <label className={labelCls}>Environment Variables(用户必填)</label>
            <button type="button" onClick={addEnvVar} className="text-xs text-[#6366F1] hover:underline">+ 添加</button>
          </div>
          <div className="space-y-2">
            {form.env_required.map((e, i) => (
              <div key={i} className="grid grid-cols-[1fr_1fr_60px_60px] gap-2 items-center">
                <input value={e.key} onChange={(ev) => updEnvVar(i, { key: ev.target.value })} placeholder="KEY" className={inputCls} />
                <input value={e.label} onChange={(ev) => updEnvVar(i, { label: ev.target.value })} placeholder="显示名" className={inputCls} />
                <label className="text-xs text-[var(--text-2)] flex items-center gap-1">
                  <input type="checkbox" checked={e.required} onChange={(ev) => updEnvVar(i, { required: ev.target.checked })} />
                  必填
                </label>
                <button type="button" onClick={() => delEnvVar(i)} className="text-xs text-red-500">删除</button>
              </div>
            ))}
          </div>
        </div>

        <details className="border border-[var(--border)] rounded-lg p-3" open={mode === "edit"}>
          <summary className="cursor-pointer text-sm font-medium text-[var(--text-1)]">
            可选元数据 (npm 包名 / 主页 / 工具列表 / 备注)
          </summary>
          <div className="mt-3 space-y-3">
            <div>
              <label className={labelCls}>npm package</label>
              <input value={form.npm_package} onChange={(e) => upd("npm_package", e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className={labelCls}>主页 URL</label>
              <input value={form.homepage_url} onChange={(e) => upd("homepage_url", e.target.value)} className={inputCls} />
            </div>
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className={labelCls}>Available Tools</label>
                <button type="button" onClick={addTool} className="text-xs text-[#6366F1] hover:underline">+ 添加</button>
              </div>
              {form.available_tools.map((t, i) => (
                <div key={i} className="grid grid-cols-[1fr_2fr_60px] gap-2 mb-2">
                  <input value={t.name} onChange={(ev) => updTool(i, { name: ev.target.value })} placeholder="tool name" className={inputCls} />
                  <input value={t.description || ""} onChange={(ev) => updTool(i, { description: ev.target.value })} placeholder="描述" className={inputCls} />
                  <button type="button" onClick={() => delTool(i)} className="text-xs text-red-500">删除</button>
                </div>
              ))}
            </div>
          </div>
        </details>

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
          <button type="submit" disabled={submitting} className="px-5 py-2 rounded-lg bg-[#6366F1] text-white text-sm font-medium hover:bg-[#5558E6] disabled:opacity-50">
            {submitting ? "提交中..." : mode === "create" ? "创建" : "保存修改"}
          </button>
          <Link href="/admin/mcp" className="px-5 py-2 rounded-lg border border-[var(--border)] text-sm font-medium hover:bg-[var(--bg-hover)]">
            取消
          </Link>
        </div>
      </form>
    </div>
  );
}

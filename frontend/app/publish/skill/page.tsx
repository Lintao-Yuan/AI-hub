"use client";

import { useState, useCallback, useRef, useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import JSZip from "jszip";
import yaml from "js-yaml";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { useToast } from "@/components/ui/Toast";
import { DeptScopeSelector } from "@/components/ui/DeptScopeSelector";
import { MarkdownTextarea } from "@/components/ui/MarkdownTextarea";
import { api } from "@/lib/api";

// ─── Types ────────────────────────────────────────────────────────────────────

interface ValidationError {
  rule: string;
  message: string;
  severity: "error" | "warning";
}

interface FileEntry {
  path: string;
  size: number;
}

interface ValidationResult {
  errors: ValidationError[];
  warnings: ValidationError[];
  meta: {
    name: string;
    description: string;
    fileTree: FileEntry[];
    totalSize: number;
    fileCount: number;
    frontmatterVersion: string | null;  // metadata.version from SKILL.md, used to prefill the form
  } | null;
}

// ─── Constants ────────────────────────────────────────────────────────────────

const ALLOWED_EXTENSIONS = new Set([
  ".md", ".json", ".yaml", ".yml", ".js", ".cjs", ".mjs", ".ts", ".py", ".sh",
  ".png", ".jpg", ".jpeg", ".svg",
  ".xml",
]);

const FORBIDDEN_EXTENSIONS = new Set([
  ".exe", ".dll", ".so", ".bin", ".dylib", ".com", ".bat", ".cmd",
]);

const MAX_TOTAL_SIZE = 10 * 1024 * 1024; // 10MB
const MAX_FILE_SIZE = 1 * 1024 * 1024;   // 1MB
const MAX_FILE_COUNT = 100;
const MAX_SKILL_LINES = 500;
const MAX_DESC_LENGTH = 1024;
const NAME_PATTERN = /^[a-z0-9][a-z0-9-]*[a-z0-9]$/;

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getExtension(path: string): string {
  const idx = path.lastIndexOf(".");
  return idx >= 0 ? path.slice(idx).toLowerCase() : "";
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function buildTreeLines(files: FileEntry[]): string[] {
  const lines: string[] = [];
  const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path));

  for (let i = 0; i < sorted.length; i++) {
    const parts = sorted[i].path.split("/");
    const indent = parts.length - 1;
    const isLast = i === sorted.length - 1 ||
      sorted[i + 1].path.split("/").slice(0, indent).join("/") !==
      parts.slice(0, indent).join("/");
    const connector = isLast ? "└── " : "├── ";
    const prefix = "│   ".repeat(Math.max(0, indent - 1)) + (indent > 0 ? connector : "");
    lines.push(`${prefix}${parts[parts.length - 1]}`);
  }
  return lines;
}

// ─── Validation Engine ────────────────────────────────────────────────────────

async function validateZip(file: File): Promise<ValidationResult> {
  const errors: ValidationError[] = [];
  const warnings: ValidationError[] = [];

  // Load zip
  let zip: JSZip;
  try {
    const buffer = await file.arrayBuffer();
    zip = await JSZip.loadAsync(buffer);
  } catch {
    errors.push({ rule: "zip_parse", message: "ZIP 文件解析失败，请确认文件未损坏", severity: "error" });
    return { errors, warnings, meta: null };
  }

  // Collect all entries (files only, skip directories)
  const allPaths = Object.keys(zip.files).filter((p) => !zip.files[p].dir);

  // ─── Root directory detection ───────────────────────────────────────────────
  let basePath = "";

  const hasRootSkillMd = allPaths.some(
    (p) => p === "SKILL.md" || p === "skill.md"
  );

  if (hasRootSkillMd) {
    // Case A: SKILL.md at root
    basePath = "";
  } else {
    // Check for single top-level directory
    const topLevelDirs = new Set<string>();
    for (const p of allPaths) {
      const firstSlash = p.indexOf("/");
      if (firstSlash > 0) {
        topLevelDirs.add(p.slice(0, firstSlash));
      } else {
        topLevelDirs.add("__ROOT_FILE__");
      }
    }

    if (topLevelDirs.size === 1 && !topLevelDirs.has("__ROOT_FILE__")) {
      const singleDir = [...topLevelDirs][0];
      const hasNestedSkillMd = allPaths.some(
        (p) => p === `${singleDir}/SKILL.md` || p === `${singleDir}/skill.md`
      );
      if (hasNestedSkillMd) {
        // Case B: single dir containing SKILL.md
        basePath = singleDir + "/";
      } else {
        // Case C
        errors.push({
          rule: "skill_md_missing",
          message: "未找到 SKILL.md 文件，请确保包根目录或单一子目录下包含 SKILL.md",
          severity: "error",
        });
        return { errors, warnings, meta: null };
      }
    } else {
      // Case D: multiple top-level dirs, no SKILL.md
      errors.push({
        rule: "skill_md_missing",
        message: "未找到 SKILL.md 文件，包含多个顶层目录且均无 SKILL.md",
        severity: "error",
      });
      return { errors, warnings, meta: null };
    }
  }

  // ─── Build relative file list ─────────────────────────────────────────────
  const fileEntries: FileEntry[] = [];
  let totalSize = 0;

  for (const p of allPaths) {
    if (!p.startsWith(basePath) && basePath) continue;
    const relativePath = basePath ? p.slice(basePath.length) : p;
    if (!relativePath) continue;

    const content = await zip.files[p].async("uint8array");
    const size = content.byteLength;
    fileEntries.push({ path: relativePath, size });
    totalSize += size;
  }

  // ─── Package-level checks ─────────────────────────────────────────────────

  if (totalSize > MAX_TOTAL_SIZE) {
    errors.push({
      rule: "max_total_size",
      message: `包总大小 ${(totalSize / 1024 / 1024).toFixed(2)}MB 超过 10MB 限制`,
      severity: "error",
    });
  }

  if (fileEntries.length > MAX_FILE_COUNT) {
    errors.push({
      rule: "max_file_count",
      message: `文件数量 ${fileEntries.length} 超过 100 个限制`,
      severity: "error",
    });
  }

  for (const entry of fileEntries) {
    if (entry.size > MAX_FILE_SIZE) {
      errors.push({
        rule: "max_single_file_size",
        message: `文件 ${entry.path} 大小 ${(entry.size / 1024 / 1024).toFixed(2)}MB 超过单文件 1MB 限制`,
        severity: "error",
      });
    }

    const ext = getExtension(entry.path);
    if (FORBIDDEN_EXTENSIONS.has(ext)) {
      errors.push({
        rule: "forbidden_extension",
        message: `文件 ${entry.path} 为禁止的可执行文件类型`,
        severity: "error",
      });
    } else if (ext && !ALLOWED_EXTENSIONS.has(ext)) {
      errors.push({
        rule: "disallowed_extension",
        message: `文件 ${entry.path} 类型不允许，支持的类型：.md, .json, .yaml, .yml, .js, .ts, .py, .sh, .png, .jpg, .svg, .xml`,
        severity: "error",
      });
    }
  }

  // ─── SKILL.md checks ──────────────────────────────────────────────────────
  const skillMdPath = allPaths.find(
    (p) => p === `${basePath}SKILL.md` || p === `${basePath}skill.md`
  );

  if (!skillMdPath) {
    errors.push({ rule: "skill_md_missing", message: "未找到 SKILL.md 文件", severity: "error" });
    return { errors, warnings, meta: null };
  }

  const skillMdContent = await zip.files[skillMdPath].async("string");
  const lines = skillMdContent.split("\n");

  // Total lines check
  if (lines.length > MAX_SKILL_LINES) {
    errors.push({
      rule: "skill_md_lines",
      message: `SKILL.md 共 ${lines.length} 行，超过 500 行限制，请将内容拆分到 references/ 目录`,
      severity: "error",
    });
  }

  // Frontmatter checks
  if (lines[0]?.trim() !== "---") {
    errors.push({
      rule: "frontmatter_start",
      message: "SKILL.md 首行必须是 `---`（YAML frontmatter 开始标记）",
      severity: "error",
    });
    return { errors, warnings, meta: null };
  }

  // Find closing ---
  let closingIdx = -1;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].trim() === "---") {
      closingIdx = i;
      break;
    }
  }

  if (closingIdx < 0) {
    errors.push({
      rule: "frontmatter_close",
      message: "SKILL.md frontmatter 未闭合，缺少结束的 `---`",
      severity: "error",
    });
    return { errors, warnings, meta: null };
  }

  // Parse YAML
  const yamlStr = lines.slice(1, closingIdx).join("\n");
  let frontmatter: Record<string, unknown>;
  try {
    frontmatter = yaml.load(yamlStr) as Record<string, unknown>;
    if (!frontmatter || typeof frontmatter !== "object") {
      throw new Error("frontmatter 不是有效的对象");
    }
  } catch (e) {
    errors.push({
      rule: "yaml_parse",
      message: `SKILL.md frontmatter YAML 解析失败：${e instanceof Error ? e.message : String(e)}`,
      severity: "error",
    });
    return { errors, warnings, meta: null };
  }

  // name field
  const name = frontmatter.name as string | undefined;
  if (!name) {
    errors.push({ rule: "name_required", message: "SKILL.md 缺少必填字段 `name`", severity: "error" });
  } else if (!NAME_PATTERN.test(name) || name.length < 2 || name.length > 64) {
    errors.push({
      rule: "name_format",
      message: "name 字段格式错误：只允许小写字母、数字和连字符，2-64 字符，不能以连字符开头或结尾",
      severity: "error",
    });
  }

  // description field
  const description = frontmatter.description as string | undefined;
  if (!description || !description.trim()) {
    errors.push({ rule: "description_required", message: "SKILL.md 缺少必填字段 `description`", severity: "error" });
  } else if (description.length > MAX_DESC_LENGTH) {
    errors.push({
      rule: "description_length",
      message: `description 长度 ${description.length} 超过 1024 字符限制`,
      severity: "error",
    });
  }

  // Body non-empty
  const body = lines.slice(closingIdx + 1).join("\n").trim();
  if (!body) {
    errors.push({
      rule: "body_empty",
      message: "SKILL.md frontmatter 后正文为空",
      severity: "error",
    });
  }

  const meta = {
    name: (name as string) || "(unknown)",
    description: (description as string) || "",
    fileTree: fileEntries,
    totalSize,
    fileCount: fileEntries.length,
    frontmatterVersion: (() => {
      const md = (frontmatter.metadata as Record<string, unknown> | undefined) ?? undefined;
      const v = md && typeof md === "object" ? (md.version as unknown) : undefined;
      return typeof v === "string" && /^\d+\.\d+\.\d+$/.test(v) ? v : null;
    })(),
  };

  return { errors, warnings, meta };
}

// ─── GitHub Preview Types ────────────────────────────────────────────────────

interface GitHubPreview {
  name: string;
  description: string;
  skill_md_content: string;
  files: Record<string, string>;
  content_hash: string;
  audit_score: number;
  audit_risks: { level: string; file: string; line: number; detail: string }[];
  github_owner: string;
  github_repo: string;
  skill_md_path: string;
}

interface ScannedSkill {
  name: string;
  description: string;
  skill_md_path: string;
  dir_path: string;
}

interface ScanResult {
  github_owner: string;
  github_repo: string;
  skills: ScannedSkill[];
  total: number;
}

// ─── Page Component ───────────────────────────────────────────────────────────

export default function PublishPage() {
  const router = useRouter();
  const { showToast } = useToast();

  // ─── Mode ────────────────────────────────────────────────────────────────────
  const [mode, setMode] = useState<"zip" | "github">("zip");

  // ─── Zip mode state ──────────────────────────────────────────────────────────
  const [file, setFile] = useState<File | null>(null);
  const [validating, setValidating] = useState(false);
  const [result, setResult] = useState<ValidationResult | null>(null);
  const [version, setVersion] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [displayNameError, setDisplayNameError] = useState<string | null>(null);
  const validateDisplayName = (v: string): string | null => {
    if (!v.trim()) return "请填写展示名称";
    if (!/[一-龥]/.test(v)) return "展示名称必须包含中文(纯英文不利于团队成员搜索)";
    return null;
  };
  const [descriptionZh, setDescriptionZh] = useState("");

  // ─── GitHub mode state ───────────────────────────────────────────────────────
  const [githubUrl, setGithubUrl] = useState("");
  const [scanning, setScanning] = useState(false);
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const [selectedSkillPath, setSelectedSkillPath] = useState<string | null>(null);
  const [detecting, setDetecting] = useState(false);
  const [ghPreview, setGhPreview] = useState<GitHubPreview | null>(null);
  const [ghError, setGhError] = useState("");

  // ─── Shared state ────────────────────────────────────────────────────────────
  const [tags, setTags] = useState<string[]>([]);
  const [changelog, setChangelog] = useState("");
  const [visibility, setVisibility] = useState<"public" | "namespace_only">("public");
  const [visibleDeptIds, setVisibleDeptIds] = useState<number[]>([]);
  const [availableTags, setAvailableTags] = useState<string[]>([]);
  const [tagDropdownOpen, setTagDropdownOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState("");
  const [dragOver, setDragOver] = useState(false);

  // ─── Existence probe ─────────────────────────────────────────────────────────
  // null = 还没探测;{exists:false} = 是新 skill;{exists:true,...} = 是更新
  const [existsInfo, setExistsInfo] = useState<
    | null
    | { exists: false }
    | { exists: true; current_version: string | null }
  >(null);

  const inputRef = useRef<HTMLInputElement>(null);

  // Fetch available tags
  useEffect(() => {
    api.get<{ tags: { id: number; name: string; category: string }[] }>("/api/tags")
      .then((data) => setAvailableTags((data.tags || []).map((t) => t.name)))
      .catch(() => setAvailableTags([
        "编码开发", "测试调试", "文档写作", "数据分析", "办公协作",
        "项目研发", "DevOps", "设计多媒体", "AI 构建", "业务系统", "其他",
      ]));
  }, []);

  // ─── Zip file handling ─────────────────────────────────────────────────────

  const handleFile = useCallback(async (f: File) => {
    setFile(f);
    setResult(null);
    setSubmitError("");
    setVersion("");
    setExistsInfo(null);
    setValidating(true);
    try {
      const res = await validateZip(f);
      setResult(res);
      // Prefill version from SKILL.md frontmatter — 发布人可以改
      if (res.meta?.frontmatterVersion) {
        setVersion(res.meta.frontmatterVersion);
      }
      // 探测是否已存在 → 决定后面要不要把 changelog 切成必填
      if (res.meta?.name && res.errors.length === 0) {
        try {
          const info = await api.get<{
            exists: boolean;
            current_version?: string | null;
          }>(`/api/skills/${encodeURIComponent(res.meta.name)}/exists`);
          if (info.exists) {
            setExistsInfo({ exists: true, current_version: info.current_version ?? null });
          } else {
            setExistsInfo({ exists: false });
          }
        } catch {
          // 探测失败不挡发布,当作新 skill 走
          setExistsInfo({ exists: false });
        }
      }
    } catch {
      setResult({
        errors: [{ rule: "unexpected", message: "验证过程发生未知错误", severity: "error" }],
        warnings: [],
        meta: null,
      });
    }
    setValidating(false);
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragOver(false);
      const f = e.dataTransfer.files[0];
      if (f && f.name.endsWith(".zip")) {
        handleFile(f);
      }
    },
    [handleFile]
  );

  const handleSelect = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const f = e.target.files?.[0];
      if (f) handleFile(f);
    },
    [handleFile]
  );

  const resetZip = () => {
    setFile(null);
    setResult(null);
    setSubmitError("");
    setVersion("");
    setDisplayName("");
    setTags([]);
    setChangelog("");
    setVisibility("public");
    setExistsInfo(null);
    if (inputRef.current) inputRef.current.value = "";
  };

  // ─── GitHub detect ─────────────────────────────────────────────────────────

  // ─── GitHub scan ────────────────────────────────────────────────────────────

  const handleScan = async () => {
    if (!githubUrl.trim()) return;
    setScanning(true);
    setGhError("");
    setScanResult(null);
    setSelectedSkillPath(null);
    setGhPreview(null);
    setSubmitError("");
    try {
      const data = await api.post<ScanResult>("/api/skills/scan-github", {
        github_url: githubUrl.trim(),
      });
      setScanResult(data);
      // If only 1 skill found, auto-select and preview it
      if (data.skills.length === 1) {
        setSelectedSkillPath(data.skills[0].skill_md_path);
        await handlePreviewSkill(data.skills[0].skill_md_path);
      }
    } catch (e) {
      setGhError(e instanceof Error ? e.message : "扫描失败");
    }
    setScanning(false);
  };

  const handlePreviewSkill = async (skillPath: string) => {
    setDetecting(true);
    setGhError("");
    setGhPreview(null);
    try {
      const data = await api.post<GitHubPreview>("/api/skills/preview-github", {
        github_url: githubUrl.trim(),
        skill_path: skillPath,
      });
      setGhPreview(data);
      setSelectedSkillPath(skillPath);
    } catch (e) {
      setGhError(e instanceof Error ? e.message : "预览失败");
    }
    setDetecting(false);
  };

  const resetGithub = () => {
    setGithubUrl("");
    setScanResult(null);
    setSelectedSkillPath(null);
    setGhPreview(null);
    setGhError("");
    setSubmitError("");
    setTags([]);
    setVisibility("public");
  };

  // ─── Submit ────────────────────────────────────────────────────────────────

  const handleZipSubmit = async () => {
    if (!file || !result?.meta) return;
    const semverPattern = /^\d+\.\d+\.\d+$/;
    if (!semverPattern.test(version)) {
      setSubmitError("版本号格式错误，请使用 semver 格式，例如 1.0.0");
      return;
    }
    if (!displayName.trim()) {
      setSubmitError("请填写展示名称(中文)");
      return;
    }
    if (!/[一-龥]/.test(displayName)) {
      setSubmitError("展示名称必须包含中文(纯英文不利于团队成员搜索)");
      return;
    }
    if (!descriptionZh.trim()) {
      setSubmitError("请填写中文描述");
      return;
    }
    // 更新已有 skill 必须填本次版本说明 — 后端会再校验一次,这里前置拦截给更好提示
    if (existsInfo?.exists && !changelog.trim()) {
      setSubmitError("更新已有 Skill 必须填写本次版本说明(简单写一下改了什么)");
      return;
    }
    setSubmitting(true);
    setSubmitError("");
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("version", version);
      formData.append("tags", tags.join(","));
      formData.append("visibility", visibility);
      formData.append("visible_dept_ids", visibleDeptIds.join(","));
      formData.append("changelog", changelog || "");
      formData.append("display_name", displayName.trim());
      formData.append("description_zh", descriptionZh.trim());
      const uploadResult = await api.upload<{ name: string }>("/api/skills/upload", formData);
      router.push(`/publish/result?type=skill&status=success&name=${encodeURIComponent(uploadResult.name || result.meta.name)}`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "提交失败";
      setSubmitError(msg);
      router.push(`/publish/result?type=skill&status=error&message=${encodeURIComponent(msg)}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleGithubSubmit = async () => {
    if (!ghPreview) return;
    if (!displayName.trim()) {
      setSubmitError("请填写展示名称(中文)");
      return;
    }
    if (!/[一-龥]/.test(displayName)) {
      setSubmitError("展示名称必须包含中文(纯英文不利于团队成员搜索)");
      return;
    }
    if (!descriptionZh.trim()) {
      setSubmitError("请填写中文描述");
      return;
    }
    setSubmitting(true);
    setSubmitError("");
    try {
      const data = await api.post<{ name: string }>("/api/skills/submit-github", {
        github_url: githubUrl.trim(),
        skill_path: selectedSkillPath,
        tags,
        visibility,
        visible_dept_ids: visibleDeptIds,
        display_name: displayName.trim(),
        description_zh: descriptionZh.trim(),
      });
      router.push(`/publish/result?type=skill&status=success&name=${encodeURIComponent(data.name || ghPreview.name)}`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "提交失败";
      setSubmitError(msg);
      router.push(`/publish/result?type=skill&status=error&message=${encodeURIComponent(msg)}`);
    } finally {
      setSubmitting(false);
    }
  };

  // ─── Derived state ─────────────────────────────────────────────────────────

  const hasErrors = result ? result.errors.length > 0 : false;
  const isValid = result !== null && !hasErrors && result.meta !== null;

  // ─── Score color helper ────────────────────────────────────────────────────

  const scoreColor = (score: number) => {
    if (score >= 80) return "text-[var(--success)]";
    if (score >= 60) return "text-yellow-500";
    return "text-[var(--danger)]";
  };

  const scoreBg = (score: number) => {
    if (score >= 80) return "bg-[var(--success-soft)]";
    if (score >= 60) return "bg-yellow-50 dark:bg-yellow-900/20";
    return "bg-[var(--danger-soft)]";
  };

  // ─── Shared tags/visibility/changelog section ──────────────────────────────

  const renderSharedFields = () => (
    <div className="mt-8 rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] p-6 space-y-5">
      <h3 className="text-base font-semibold text-[var(--text-0)]">
        {mode === "zip" ? "发布信息" : "收录信息"}
      </h3>

      {mode === "zip" && (
        <>
          {/* Display name */}
          <div>
            <label className="block text-sm font-medium text-[var(--text-1)] mb-1.5">
              展示名称 <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => {
                setDisplayName(e.target.value);
                if (displayNameError) setDisplayNameError(validateDisplayName(e.target.value));
              }}
              onBlur={(e) => setDisplayNameError(validateDisplayName(e.target.value))}
              placeholder="请用中文填写,如:飞书文档助手"
              className={`w-full rounded-lg bg-[var(--bg-muted)] border px-4 py-2.5 text-sm text-[var(--text-1)] placeholder:text-[var(--text-3)] outline-none focus:ring-2 transition-all ${
                displayNameError
                  ? "border-red-400 focus:border-red-500 focus:ring-red-200"
                  : "border-[var(--border)] focus:border-[var(--accent)] focus:ring-[var(--accent-soft)]"
              }`}
            />
            {displayNameError ? (
              <p className="text-xs text-red-500 mt-1">{displayNameError}</p>
            ) : (
              <p className="text-xs text-[var(--text-3)] mt-1">⚠️ 必须包含中文,纯英文名会让团队成员搜不到</p>
            )}
          </div>
          {/* 中文描述(覆盖 SKILL.md 英文 description,在用户端优先展示) */}
          <div>
            <label className="block text-sm font-medium text-[var(--text-1)] mb-1.5">
              中文描述 <span className="text-red-500">*</span>
            </label>
            <MarkdownTextarea
              value={descriptionZh}
              onChange={(v) => setDescriptionZh(v.slice(0, 300))}
              maxLength={300}
              rows={3}
              required
              placeholder="请用中文一句话说明这个 Skill 能做什么(给非技术同事看的;支持 Markdown,可加链接、加粗)"
            />
          </div>
          {/* Version */}
          <div>
            <label className="block text-sm font-medium text-[var(--text-1)] mb-1.5">版本号 <span className="text-red-500">*</span></label>
            <input type="text" value={version} onChange={(e) => setVersion(e.target.value)} placeholder="1.0.0" className="w-full max-w-[200px] rounded-lg bg-[var(--bg-muted)] border border-[var(--border)] px-4 py-2.5 text-sm text-[var(--text-1)] font-mono placeholder:text-[var(--text-3)] outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)] transition-all" />
            <p className="text-xs text-[var(--text-3)] mt-1">
              {result?.meta?.frontmatterVersion
                ? <>已自动从 SKILL.md frontmatter 读取 <code className="font-mono">{result.meta.frontmatterVersion}</code>,可修改</>
                : "semver 格式，例如 1.0.0、2.1.3"}
            </p>
            {existsInfo?.exists && (
              <div className="mt-2 px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300">
                ⚠ 检测到 <code className="font-mono">{result?.meta?.name}</code> 已存在,这是一次<strong>更新</strong>。
                {existsInfo.current_version && <> 当前版本 <code className="font-mono">{existsInfo.current_version}</code>,新版本号必须更大。</>}
              </div>
            )}
            {existsInfo && !existsInfo.exists && (
              <div className="mt-2 px-3 py-2 rounded-lg bg-sky-50 dark:bg-sky-900/20 border border-sky-200 dark:border-sky-800 text-xs text-sky-700 dark:text-sky-300">
                ℹ 检测到 <code className="font-mono">{result?.meta?.name}</code> 是新 Skill,这是一次<strong>新建</strong>发布。
              </div>
            )}
          </div>
        </>
      )}

      {mode === "github" && ghPreview && (
        <div>
          <label className="block text-sm font-medium text-[var(--text-1)] mb-1.5">版本号（内容 Hash）</label>
          <input type="text" value={ghPreview.content_hash.slice(0, 12)} readOnly className="w-full max-w-[200px] rounded-lg bg-[var(--bg-muted)] border border-[var(--border)] px-4 py-2.5 text-sm text-[var(--text-2)] font-mono cursor-not-allowed" />
          <p className="text-xs text-[var(--text-3)] mt-1">基于 SKILL.md 内容的 SHA256 哈希自动生成</p>
        </div>
      )}

      {/* Tags dropdown */}
      <div>
        <label className="block text-sm font-medium text-[var(--text-1)] mb-1.5">
          标签
        </label>
        <div className="relative">
          <button type="button" onClick={() => setTagDropdownOpen(!tagDropdownOpen)} className="w-full flex items-center justify-between rounded-lg bg-[var(--bg-muted)] border border-[var(--border)] px-4 py-2.5 text-sm text-left outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)] transition-all">
            <span className={tags.length > 0 ? "text-[var(--text-1)]" : "text-[var(--text-3)]"}>{tags.length > 0 ? `已选 ${tags.length} 个标签` : "点击选择标签"}</span>
            <svg className={`w-4 h-4 text-[var(--text-3)] transition-transform ${tagDropdownOpen ? "rotate-180" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" /></svg>
          </button>
          {tagDropdownOpen && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setTagDropdownOpen(false)} />
              <div className="absolute z-40 top-full left-0 right-0 mt-1 bg-[var(--bg-surface)] border border-[var(--border)] rounded-lg shadow-lg max-h-[240px] overflow-y-auto">
                {availableTags.map((tag) => {
                  const selected = tags.includes(tag);
                  return (
                    <button key={tag} type="button" onClick={() => { if (selected) setTags(tags.filter((t) => t !== tag)); else setTags([...tags, tag]); }} className={`w-full flex items-center gap-3 px-4 py-2.5 text-sm text-left transition-colors ${selected ? "bg-[var(--accent-soft)] text-[var(--accent)]" : "text-[var(--text-1)] hover:bg-[var(--bg-muted)]"}`}>
                      <span className={`w-4 h-4 rounded border flex-shrink-0 flex items-center justify-center ${selected ? "bg-[var(--accent)] border-[var(--accent)]" : "border-[var(--border-accent)]"}`}>
                        {selected && <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7"/></svg>}
                      </span>
                      {tag}
                    </button>
                  );
                })}
                {availableTags.length === 0 && <div className="px-4 py-3 text-sm text-[var(--text-3)]">暂无可用标签，请联系管理员创建</div>}
              </div>
            </>
          )}
        </div>
        {tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mt-2">
            {tags.map((t) => (
              <span key={t} className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-md bg-[var(--tag-bg)] text-[var(--tag-text)]">
                {t}
                <button type="button" onClick={() => setTags(tags.filter((x) => x !== t))} className="hover:text-red-500 transition-colors">x</button>
              </span>
            ))}
          </div>
        )}
      </div>

      {mode === "zip" && (
        <div>
          <label className="block text-sm font-medium text-[var(--text-1)] mb-1.5">
            发布说明{" "}
            {existsInfo?.exists ? (
              <span className="text-red-500">*</span>
            ) : (
              <span className="text-[var(--text-3)] font-normal">（选填）</span>
            )}
          </label>
          <textarea
            value={changelog}
            onChange={(e) => setChangelog(e.target.value)}
            placeholder={existsInfo?.exists
              ? "本次版本改了什么?(必填,会写进版本更新记录,例:修了 KML 导出乱码)"
              : "本次版本的改动说明"}
            rows={3}
            className={`w-full rounded-lg bg-[var(--bg-muted)] border px-4 py-2.5 text-sm text-[var(--text-1)] placeholder:text-[var(--text-3)] outline-none focus:ring-2 focus:ring-[var(--accent-soft)] transition-all resize-none ${
              existsInfo?.exists && !changelog.trim()
                ? "border-amber-300 focus:border-amber-500"
                : "border-[var(--border)] focus:border-[var(--accent)]"
            }`}
          />
          {existsInfo?.exists && (
            <p className="text-xs text-[var(--text-3)] mt-1">
              更新已有 Skill 必须填本次说明,系统会作为版本更新记录展示给所有用户。
            </p>
          )}
        </div>
      )}

      {/* 可见范围(自动识别发布人部门) */}
      <div>
        <label className="block text-sm font-medium text-[var(--text-1)] mb-2">可见范围</label>
        <div className="rounded-lg bg-[var(--bg-muted)] border border-[var(--border)] px-3 py-2.5 text-sm text-[var(--text-2)]">
          📍 自动设置为你的部门(发布人所在 L1/L2/L3 部门),发布后由管理员调整
        </div>
      </div>
    </div>
  );

  // ─── Render ────────────────────────────────────────────────────────────────

  return (
    <>
      <div className="max-w-[720px] mx-auto px-6 py-12">
        {/* Header */}
        <Link
          href="/publish"
          className="text-sm text-[var(--text-3)] hover:text-[var(--text-1)] mb-3 inline-block"
        >
          ← 返回发布页
        </Link>
        <h1 className="font-display text-[36px] font-bold text-[var(--text-0)] mb-2">
          发布 Skill
        </h1>
        <p className="text-[var(--text-2)] font-light mb-8">
          上传内部 Skill 包或收录第三方 GitHub 仓库，经审核后全员可用
        </p>

        {/* Mode tabs */}
        <div className="flex border-b border-[var(--border)] mb-8">
          <button onClick={() => setMode("zip")} className={`px-5 py-3 text-sm font-medium border-b-2 transition-all ${mode === "zip" ? "border-[var(--accent)] text-[var(--accent)]" : "border-transparent text-[var(--text-3)] hover:text-[var(--text-1)]"}`}>
            上传 Zip 包
          </button>
          <button onClick={() => setMode("github")} className={`px-5 py-3 text-sm font-medium border-b-2 transition-all ${mode === "github" ? "border-[var(--accent)] text-[var(--accent)]" : "border-transparent text-[var(--text-3)] hover:text-[var(--text-1)]"}`}>
            收录 GitHub 仓库
          </button>
        </div>

        {/* ═══ ZIP MODE ═══ */}
        {mode === "zip" && (
          <>
            {/* Upload zone */}
            <div
              className={`relative border-2 border-dashed rounded-2xl p-12 text-center transition-all cursor-pointer ${dragOver ? "border-[var(--accent)] bg-[var(--accent-soft)]" : file ? "border-[var(--border-accent)] bg-[var(--bg-muted)]" : "border-[var(--border)] hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]"}`}
              onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={handleDrop}
              onClick={() => inputRef.current?.click()}
            >
              <input ref={inputRef} type="file" accept=".zip" className="hidden" onChange={handleSelect} />
              {!file ? (
                <>
                  <div className="mx-auto w-16 h-16 rounded-2xl bg-[var(--accent-soft)] flex items-center justify-center mb-4">
                    <svg className="w-8 h-8 text-[var(--accent)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 16.5V9.75m0 0l3 3m-3-3l-3 3M6.75 19.5a4.5 4.5 0 01-1.41-8.775 5.25 5.25 0 0110.233-2.33 3 3 0 013.758 3.848A3.752 3.752 0 0118 19.5H6.75z" />
                    </svg>
                  </div>
                  <p className="text-[var(--text-1)] font-medium mb-1">拖拽 .zip 文件到此处，或点击选择文件</p>
                  <p className="text-sm text-[var(--text-3)]">仅支持 .zip 格式，最大 10MB</p>
                </>
              ) : (
                <div onClick={(e) => e.stopPropagation()}>
                  <div className="mx-auto w-12 h-12 rounded-xl bg-[var(--accent-soft)] flex items-center justify-center mb-3">
                    <svg className="w-6 h-6 text-[var(--accent)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
                    </svg>
                  </div>
                  <p className="text-[var(--text-0)] font-medium">{file.name}</p>
                  <p className="text-sm text-[var(--text-3)] mt-1">{formatSize(file.size)}</p>
                  <button onClick={(e) => { e.stopPropagation(); resetZip(); }} className="mt-3 text-sm text-[var(--accent)] hover:underline font-medium">重新选择</button>
                </div>
              )}
            </div>

            {/* Validating spinner */}
            {validating && (
              <div className="mt-6 flex items-center gap-3 text-[var(--text-2)]">
                <div className="w-5 h-5 border-2 border-[var(--accent)] border-t-transparent rounded-full animate-spin" />
                <span className="text-sm">正在解压并验证文件内容...</span>
              </div>
            )}

            {/* Validation errors */}
            {result && hasErrors && (
              <div className="mt-6 rounded-xl border-l-4 border-l-[var(--danger)] bg-[var(--danger-soft)] p-5">
                <div className="flex items-center gap-2 mb-3">
                  <svg className="w-5 h-5 text-[var(--danger)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" /></svg>
                  <span className="font-semibold text-[var(--danger)] text-sm">验证未通过（{result.errors.length} 个错误）</span>
                </div>
                <ul className="space-y-2">
                  {result.errors.map((err, i) => (
                    <li key={i} className="flex items-start gap-2 text-sm text-[var(--text-1)]">
                      <span className="text-[var(--danger)] mt-0.5 shrink-0">&#x2716;</span>
                      <span>{err.message}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Shared fields — always visible in zip mode */}
            {renderSharedFields()}

            {/* Validation success */}
            {isValid && result.meta && (
              <div className="mt-6 space-y-5">
                <div className="rounded-xl border-l-4 border-l-[var(--success)] bg-[var(--success-soft)] p-5">
                  <div className="flex items-center gap-2">
                    <svg className="w-5 h-5 text-[var(--success)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                    <span className="font-semibold text-[var(--success)] text-sm">验证通过</span>
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] p-6 space-y-4">
                  <div>
                    <h3 className="text-lg font-semibold text-[var(--text-0)]">{result.meta.name}</h3>
                    <p className="text-sm text-[var(--text-2)] mt-1 line-clamp-3">{result.meta.description}</p>
                  </div>
                  <div className="flex items-center gap-4 text-sm text-[var(--text-3)]">
                    <span>{result.meta.fileCount} 个文件</span>
                    <span>·</span>
                    <span>{formatSize(result.meta.totalSize)}</span>
                  </div>
                  <div className="rounded-lg bg-[var(--code-bg)] border border-[var(--border)] p-4 overflow-x-auto">
                    <pre className="font-mono text-xs text-[var(--text-2)] leading-relaxed whitespace-pre">{buildTreeLines(result.meta.fileTree).join("\n")}</pre>
                  </div>
                </div>
              </div>
            )}

            {/* Submit button — only after validation */}
            {isValid && result.meta && (
              <div className="mt-6">
                {submitError && <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-600 dark:text-red-400 text-sm px-4 py-3 rounded-lg mb-4">{submitError}</div>}
                <button onClick={handleZipSubmit} disabled={submitting || !version} className="w-full inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg bg-[var(--accent)] text-[var(--accent-text)] font-medium text-sm hover:opacity-90 transition-all disabled:opacity-50 disabled:cursor-not-allowed">
                  {submitting ? (<><div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />提交中...</>) : "提交审核"}
                </button>
              </div>
            )}
          </>
        )}

        {/* ═══ GITHUB MODE ═══ */}
        {mode === "github" && (
          <>
            {/* URL input */}
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg-surface)] p-8">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-xl bg-[var(--bg-muted)] flex items-center justify-center">
                  <svg className="w-5 h-5 text-[var(--text-1)]" viewBox="0 0 16 16" fill="currentColor">
                    <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/>
                  </svg>
                </div>
                <div>
                  <h3 className="text-base font-semibold text-[var(--text-0)]">收录 GitHub Skill</h3>
                  <p className="text-xs text-[var(--text-3)]">从 GitHub 仓库收录 SKILL.md Skill 到平台</p>
                </div>
              </div>

              <div className="flex gap-3">
                <input
                  type="text"
                  value={githubUrl}
                  onChange={(e) => setGithubUrl(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") handleScan(); }}
                  placeholder="https://github.com/owner/repo 或 .../tree/main/path/to/skill"
                  className="flex-1 rounded-lg bg-[var(--bg-muted)] border border-[var(--border)] px-4 py-2.5 text-sm text-[var(--text-1)] font-mono placeholder:text-[var(--text-3)] outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)] transition-all"
                />
                <button
                  onClick={handleScan}
                  disabled={scanning || !githubUrl.trim()}
                  className="px-6 py-2.5 rounded-lg bg-[var(--accent)] text-[var(--accent-text)] font-medium text-sm hover:opacity-90 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 shrink-0"
                >
                  {scanning ? (<><div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />扫描中</>) : "扫描"}
                </button>
              </div>

              {/* URL format hints */}
              <div className="mt-3 space-y-1">
                <p className="text-xs text-[var(--text-3)]">
                  支持两种格式：
                </p>
                <ul className="text-xs text-[var(--text-3)] space-y-0.5 ml-3">
                  <li>仓库地址 — 自动扫描仓库中所有 SKILL.md，列出供你选择</li>
                  <li>指定路径 — 如 .../tree/main/skills/my-skill，直接定位到具体 skill</li>
                </ul>
              </div>

              {(scanResult || ghPreview) && (
                <button onClick={resetGithub} className="mt-3 text-sm text-[var(--accent)] hover:underline font-medium">
                  重新输入
                </button>
              )}
            </div>

            {/* Error */}
            {ghError && (
              <div className="mt-6 rounded-xl border-l-4 border-l-[var(--danger)] bg-[var(--danger-soft)] p-5">
                <div className="flex items-center gap-2">
                  <svg className="w-5 h-5 text-[var(--danger)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" /></svg>
                  <span className="font-semibold text-[var(--danger)] text-sm">{ghError}</span>
                </div>
              </div>
            )}

            {/* Scan results — skill list for selection */}
            {scanResult && scanResult.skills.length > 1 && !ghPreview && (
              <div className="mt-6 rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] p-6">
                <h4 className="text-sm font-semibold text-[var(--text-0)] mb-1">
                  在 {scanResult.github_owner}/{scanResult.github_repo} 中发现 {scanResult.total} 个 Skill
                </h4>
                <p className="text-xs text-[var(--text-3)] mb-4">选择要收录的 Skill：</p>
                <div className="space-y-2">
                  {scanResult.skills.map((s) => (
                    <button
                      key={s.skill_md_path}
                      onClick={() => handlePreviewSkill(s.skill_md_path)}
                      disabled={detecting}
                      className={`w-full text-left rounded-lg border p-4 transition-all hover:border-[var(--accent)] hover:bg-[var(--accent-soft)] ${
                        selectedSkillPath === s.skill_md_path
                          ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                          : "border-[var(--border)]"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <span className="text-sm font-semibold text-[var(--text-0)] font-mono">{s.name}</span>
                          {s.description && (
                            <p className="text-xs text-[var(--text-3)] mt-0.5 line-clamp-1">{s.description}</p>
                          )}
                        </div>
                        <span className="text-[10px] text-[var(--text-3)] font-mono shrink-0 ml-4">{s.dir_path || "/"}</span>
                      </div>
                    </button>
                  ))}
                </div>
                {detecting && (
                  <div className="mt-4 flex items-center gap-2 text-[var(--text-2)]">
                    <div className="w-4 h-4 border-2 border-[var(--accent)] border-t-transparent rounded-full animate-spin" />
                    <span className="text-sm">正在加载预览...</span>
                  </div>
                )}
              </div>
            )}

            {/* Preview detail */}
            {ghPreview && (
              <div className="mt-6 space-y-5">
                {/* Skill info card */}
                <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] p-6 space-y-4">
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-lg font-semibold text-[var(--text-0)]">{ghPreview.name}</h3>
                        <span className="text-xs px-2 py-0.5 rounded-full bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300 font-medium">
                          第三方
                        </span>
                      </div>
                      <p className="text-sm text-[var(--text-2)] mt-1">{ghPreview.description}</p>
                    </div>
                    {scanResult && scanResult.skills.length > 1 && (
                      <button
                        onClick={() => { setGhPreview(null); setSelectedSkillPath(null); }}
                        className="text-xs text-[var(--accent)] hover:underline shrink-0"
                      >
                        返回列表
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-4 text-sm text-[var(--text-3)] flex-wrap">
                    <span>
                      <svg className="w-4 h-4 inline mr-1" viewBox="0 0 16 16" fill="currentColor"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>
                      {ghPreview.github_owner}/{ghPreview.github_repo}
                    </span>
                    <span>路径: <code className="font-mono">{ghPreview.skill_md_path}</code></span>
                    <span>{Object.keys(ghPreview.files).length} 个文件</span>
                  </div>
                </div>

                {/* Security audit */}
                <div className={`rounded-xl border border-[var(--border)] p-5 ${scoreBg(ghPreview.audit_score)}`}>
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <svg className="w-5 h-5 text-[var(--text-1)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z" /></svg>
                      <span className="font-semibold text-sm text-[var(--text-0)]">安全审计</span>
                    </div>
                    <span className={`text-2xl font-bold ${scoreColor(ghPreview.audit_score)}`}>
                      {ghPreview.audit_score}
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-[var(--border)] mb-3">
                    <div className={`h-2 rounded-full transition-all ${ghPreview.audit_score >= 80 ? "bg-[var(--success)]" : ghPreview.audit_score >= 60 ? "bg-yellow-500" : "bg-[var(--danger)]"}`} style={{ width: `${ghPreview.audit_score}%` }} />
                  </div>
                  {ghPreview.audit_risks.length === 0 ? (
                    <p className="text-sm text-[var(--success)] font-medium">未检测到安全风险</p>
                  ) : (
                    <div className="space-y-1.5">
                      {ghPreview.audit_risks.map((r, i) => (
                        <div key={i} className="flex items-start gap-2 text-sm">
                          <span className={r.level === "danger" ? "text-[var(--danger)]" : "text-yellow-500"}>{r.level === "danger" ? "!!" : "!"}</span>
                          <span className="text-[var(--text-1)]">{r.file}:{r.line} — {r.detail}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* SKILL.md preview */}
                <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-surface)] p-6">
                  <h4 className="text-sm font-semibold text-[var(--text-1)] mb-3">SKILL.md 预览</h4>
                  <div className="rounded-lg bg-[var(--code-bg)] border border-[var(--border)] p-4 max-h-[400px] overflow-y-auto">
                    <pre className="font-mono text-xs text-[var(--text-2)] leading-relaxed whitespace-pre-wrap">{ghPreview.skill_md_content}</pre>
                  </div>
                </div>

                {/* Shared fields */}
                {renderSharedFields()}

                {/* Submit */}
                <div className="mt-2">
                  {submitError && <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 text-red-600 dark:text-red-400 text-sm px-4 py-3 rounded-lg mb-4">{submitError}</div>}
                  <button
                    onClick={handleGithubSubmit}
                    disabled={submitting}
                    className="w-full inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg bg-[var(--accent)] text-[var(--accent-text)] font-medium text-sm hover:opacity-90 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {submitting ? (<><div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />提交中...</>) : "提交审核"}
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {/* Info box */}
        <div className="mt-8 rounded-xl bg-[var(--bg-muted)] border border-[var(--border)] p-5">
          <div className="flex items-start gap-3">
            <svg className="w-5 h-5 text-[var(--accent)] shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z" />
            </svg>
            <div>
              <p className="text-sm text-[var(--text-1)] font-medium mb-1">
                {mode === "zip" ? "Zip 上传说明" : "GitHub 收录说明"}
              </p>
              <p className="text-sm text-[var(--text-2)] font-light">
                {mode === "zip"
                  ? "上传后进入审核流程，管理员审核通过后自动合并到内部仓库。包内必须包含符合规范的 SKILL.md 文件。"
                  : "输入 GitHub 仓库地址后系统将自动检测 SKILL.md（支持根目录、.codex/skills/、.claude/skills/ 三个位置）。提交后需管理员审核，通过后自动同步到平台。第三方 Skill 每 3 天自动检查更新。"
                }
              </p>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

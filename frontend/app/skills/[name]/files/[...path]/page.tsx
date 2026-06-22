"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { api } from "@/lib/api";
import { MarkdownRenderer } from "@/components/ui/MarkdownRenderer";
import { Skeleton } from "@/components/ui/Skeleton";

interface FileResponse {
  name: string;
  path: string;
  content: string;
}

function detectLanguage(path: string): string | null {
  const ext = path.toLowerCase().split(".").pop() || "";
  const map: Record<string, string> = {
    md: "markdown",
    py: "python",
    js: "javascript",
    ts: "typescript",
    sh: "shell",
    json: "json",
    yaml: "yaml",
    yml: "yaml",
    toml: "toml",
  };
  return map[ext] ?? null;
}

export default function SkillFileViewerPage() {
  const params = useParams();
  const skillName = String(params.name);
  // Next.js [...path] 给的是字符串数组
  const pathSegments = Array.isArray(params.path) ? params.path : [params.path];
  const filePath = pathSegments.join("/");

  const [data, setData] = useState<FileResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    setError(null);
    api
      .get<FileResponse>(`/api/skills/${encodeURIComponent(skillName)}/files/${pathSegments.map(encodeURIComponent).join("/")}`)
      .then((d) => setData(d))
      .catch((e) => setError(e instanceof Error ? e.message : "加载失败"))
      .finally(() => setLoading(false));
  }, [skillName, filePath]); // eslint-disable-line react-hooks/exhaustive-deps

  const isMarkdown = filePath.toLowerCase().endsWith(".md");
  const lang = detectLanguage(filePath);

  return (
    <div className="max-w-4xl mx-auto px-6 md:px-10 py-8">
      {/* 面包屑 + 返回 */}
      <div className="mb-6 flex items-center gap-3 text-sm text-[var(--text-3)]">
        <Link href={`/skills/${skillName}`} className="hover:text-[var(--accent)]">
          ← {skillName}
        </Link>
        <span>›</span>
        <code className="font-mono text-[var(--text-1)] break-all">{filePath}</code>
      </div>

      {loading && (
        <div className="space-y-3">
          <Skeleton className="h-6 w-1/3" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-5/6" />
          <Skeleton className="h-4 w-4/6" />
        </div>
      )}

      {error && (
        <div className="text-center py-16 border border-dashed border-[var(--border)] rounded-2xl">
          <p className="text-[var(--text-2)] mb-2">无法加载该文件</p>
          <p className="text-xs text-[var(--text-3)]">{error}</p>
          <Link
            href={`/skills/${skillName}`}
            className="inline-block mt-4 px-4 py-1.5 rounded-lg bg-[var(--accent)] text-white text-sm hover:opacity-90"
          >
            返回 SKILL.md
          </Link>
        </div>
      )}

      {!loading && !error && data && (
        <div className="bg-[var(--bg-surface)] border border-[var(--border)] rounded-xl p-6 md:p-8">
          {isMarkdown ? (
            <MarkdownRenderer
              content={data.content}
              // 让子页里的相对引用(如 ./other.md 或 sibling.md)也能跳
              linkBase={`/skills/${skillName}/files/${filePath.split("/").slice(0, -1).join("/")}/`}
            />
          ) : (
            <pre className="text-xs overflow-x-auto bg-[var(--bg-muted)] p-4 rounded-lg">
              <code className={lang ? `language-${lang}` : undefined}>{data.content}</code>
            </pre>
          )}
        </div>
      )}
    </div>
  );
}

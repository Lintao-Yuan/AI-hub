"use client";

import { useCallback, useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Components } from "react-markdown";
import { api, API_BASE } from "@/lib/api";
import { Mermaid } from "@/components/ui/Mermaid";

interface ReportResponse {
  period_start: string;
  period_end: string;
  markdown: string;
}

const MD_COMPONENTS: Components = {
  code({ className, children, ...props }) {
    const match = /language-(\w+)/.exec(className || "");
    const lang = match?.[1];
    const text = String(children).replace(/\n$/, "");
    if (lang === "mermaid") {
      return <Mermaid code={text} />;
    }
    return (
      <code className={className} {...props}>
        {children}
      </code>
    );
  },
};

/** YYYY-MM-DD in local timezone (no UTC shift). */
function toYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

interface Preset {
  label: string;
  build: () => { start: string; end: string };
}

const PRESETS: Preset[] = [
  {
    label: "本周",
    build: () => {
      const today = new Date();
      const day = today.getDay() || 7;
      const monday = new Date(today);
      monday.setDate(today.getDate() - (day - 1));
      return { start: toYmd(monday), end: toYmd(today) };
    },
  },
  {
    label: "本月",
    build: () => {
      const today = new Date();
      const first = new Date(today.getFullYear(), today.getMonth(), 1);
      return { start: toYmd(first), end: toYmd(today) };
    },
  },
  {
    label: "上月",
    build: () => {
      const today = new Date();
      const first = new Date(today.getFullYear(), today.getMonth() - 1, 1);
      const last = new Date(today.getFullYear(), today.getMonth(), 0);
      return { start: toYmd(first), end: toYmd(last) };
    },
  },
  {
    label: "近 30 天",
    build: () => {
      const today = new Date();
      const start = new Date(today);
      start.setDate(today.getDate() - 29);
      return { start: toYmd(start), end: toYmd(today) };
    },
  },
];

export default function ReportsPage() {
  const today = toYmd(new Date());
  const defaultStart = (() => {
    const d = new Date();
    d.setDate(d.getDate() - 29);
    return toYmd(d);
  })();

  const [start, setStart] = useState(defaultStart);
  const [end, setEnd] = useState(today);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [markdown, setMarkdown] = useState<string | null>(null);

  const applyPreset = (preset: Preset) => {
    const { start: s, end: e } = preset.build();
    setStart(s);
    setEnd(e);
  };

  const generate = useCallback(async (s: string, e: string) => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.get<ReportResponse>(
        `/api/admin/reports/generate?start=${s}&end=${e}&format=preview`
      );
      setMarkdown(data.markdown);
    } catch (err) {
      setError(err instanceof Error ? err.message : "生成失败");
      setMarkdown(null);
    } finally {
      setLoading(false);
    }
  }, []);

  // Auto-preview on date change (debounced 400ms to skip rapid presses).
  useEffect(() => {
    if (!start || !end || start > end) return;
    const handle = setTimeout(() => {
      generate(start, end);
    }, 400);
    return () => clearTimeout(handle);
  }, [start, end, generate]);

  const download = async () => {
    setDownloading(true);
    setError(null);
    try {
      const token = localStorage.getItem("skills_hub_token");
      const resp = await fetch(
        `${API_BASE}/api/admin/reports/generate?start=${start}&end=${end}&format=download`,
        { headers: token ? { Authorization: `Bearer ${token}` } : {} }
      );
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({ detail: `HTTP ${resp.status}` }));
        throw new Error(err.detail || `HTTP ${resp.status}`);
      }
      const blob = await resp.blob();
      const disposition = resp.headers.get("content-disposition") || "";
      const match = disposition.match(/filename="([^"]+)"/);
      const filename = match?.[1] || `hct-hub-report-${start}_${end}.md`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "下载失败");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div>
      <h1 className="font-display text-[28px] text-[var(--text-0)] mb-1">报告中心</h1>
      <p className="text-[var(--text-2)] text-sm font-light mb-8">
        按时间段生成 HCT Hub 使用情况报告 · Markdown 格式 · 可直接贴入飞书文档渲染图表。
      </p>

      {/* ---- Config ---- */}
      <section className="bg-[var(--bg-surface)] border border-[var(--border)] rounded-2xl p-6 mb-6">
        <h2 className="text-base font-semibold text-[var(--text-0)] mb-4">报告配置</h2>

        <div className="flex flex-wrap items-end gap-4">
          <div className="flex items-center gap-2">
            <label className="text-sm text-[var(--text-2)]">时间段</label>
            <input
              type="date"
              value={start}
              max={end}
              onChange={(e) => setStart(e.target.value)}
              className="h-[34px] px-3 rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] text-sm focus-within:border-[var(--accent)] outline-none"
            />
            <span className="text-[var(--text-3)] text-sm">至</span>
            <input
              type="date"
              value={end}
              min={start}
              max={today}
              onChange={(e) => setEnd(e.target.value)}
              className="h-[34px] px-3 rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] text-sm focus-within:border-[var(--accent)] outline-none"
            />
          </div>

          <div className="flex items-center gap-2">
            {PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => applyPreset(p)}
                className="h-[34px] px-3 text-xs rounded-lg border border-[var(--border)] text-[var(--text-2)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-3 mt-6">
          <button
            type="button"
            onClick={download}
            disabled={downloading || !markdown}
            className="h-[36px] px-5 rounded-lg bg-[var(--accent)] text-white text-sm font-medium hover:bg-[var(--accent-hover)] transition-colors disabled:opacity-50"
          >
            {downloading ? "下载中..." : "📥 下载 Markdown"}
          </button>
          {loading && <span className="text-sm text-[var(--text-3)]">生成中...</span>}
          {error && <span className="text-sm text-[var(--danger)]">{error}</span>}
        </div>

        <p className="text-xs text-[var(--text-3)] mt-4 leading-relaxed">
          报告含三部分:用户变化 · 资源变化 · 部门使用分析。
          自动对比上一同等长度周期(同比)。
          图表以 Mermaid 代码嵌入,贴入飞书文档后自动渲染。
        </p>
      </section>

      {/* ---- Preview ---- */}
      {markdown && (
        <section className="bg-[var(--bg-surface)] border border-[var(--border)] rounded-2xl p-8">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-semibold text-[var(--text-0)]">报告预览</h2>
            <span className="text-xs text-[var(--text-3)]">
              图表代码块将在飞书文档/GitHub 中渲染为图形
            </span>
          </div>
          <article className="report-md text-[var(--text-1)] text-sm leading-relaxed">
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={MD_COMPONENTS}>
              {markdown}
            </ReactMarkdown>
          </article>
        </section>
      )}

      <style jsx global>{`
        .report-md h1 { font-size: 24px; font-weight: 700; margin: 8px 0 16px; color: var(--text-0); }
        .report-md h2 { font-size: 18px; font-weight: 600; margin: 24px 0 12px; padding-top: 12px; border-top: 1px solid var(--divider); color: var(--text-0); }
        .report-md h3 { font-size: 15px; font-weight: 600; margin: 16px 0 8px; color: var(--text-0); }
        .report-md p { margin: 8px 0; }
        .report-md strong { color: var(--text-0); font-weight: 600; }
        .report-md hr { display: none; }
        .report-md ul, .report-md ol { margin: 8px 0; padding-left: 24px; }
        .report-md table { border-collapse: collapse; margin: 12px 0; width: auto; font-size: 13px; }
        .report-md th, .report-md td { border: 1px solid var(--border); padding: 6px 12px; }
        .report-md th { background: var(--bg-muted); font-weight: 600; color: var(--text-0); }
        .report-md tbody tr:nth-child(even) { background: var(--bg-hover); }
        .report-md code { background: var(--bg-muted); padding: 1px 6px; border-radius: 4px; font-size: 12px; }
        .report-md pre { background: var(--bg-muted); padding: 12px; border-radius: 8px; overflow-x: auto; font-size: 12px; }
        .report-md pre code { background: transparent; padding: 0; }
        .report-md blockquote { border-left: 3px solid var(--accent); padding: 4px 12px; margin: 12px 0; color: var(--text-2); background: var(--bg-muted); }
        .report-md em { color: var(--text-3); font-style: italic; }
      `}</style>
    </div>
  );
}

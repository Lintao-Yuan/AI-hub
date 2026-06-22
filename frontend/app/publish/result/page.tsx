"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";

const TYPE_LABEL: Record<string, string> = {
  skill: "Skill",
  mcp: "MCP Server",
  plugin: "Plugin",
};

const TYPE_DETAIL_PATH: Record<string, string> = {
  skill: "/skills",
  mcp: "/mcp",
  plugin: "/plugins",
};

const TYPE_PUBLISH_PATH: Record<string, string> = {
  skill: "/publish/skill",
  mcp: "/publish/mcp",
  plugin: "/publish/plugin",
};

export default function PublishResultPage() {
  return (
    <Suspense fallback={<main className="max-w-2xl mx-auto px-6 py-16 text-center text-[var(--text-3)] text-sm">加载中...</main>}>
      <PublishResultContent />
    </Suspense>
  );
}

function PublishResultContent() {
  const sp = useSearchParams();
  const type = sp.get("type") || "skill";
  const name = sp.get("name") || "";
  const status = sp.get("status") || "success";
  const message = sp.get("message") || "";

  const typeLabel = TYPE_LABEL[type] || type;
  const ok = status === "success";

  return (
    <main className="max-w-2xl mx-auto px-6 py-16">
      <div className="rounded-2xl bg-[var(--bg-surface)] shadow-[0_1px_2px_rgba(0,0,0,0.04),0_12px_32px_-12px_rgba(0,0,0,0.10),0_0_0_1px_rgba(0,0,0,0.04)] p-10 text-center">
        {ok ? (
          <div className="mx-auto w-16 h-16 rounded-full bg-emerald-50 dark:bg-emerald-900/30 flex items-center justify-center mb-5">
            <svg className="w-9 h-9 text-emerald-600 dark:text-emerald-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <polyline points="20 6 9 17 4 12" />
            </svg>
          </div>
        ) : (
          <div className="mx-auto w-16 h-16 rounded-full bg-red-50 dark:bg-red-900/30 flex items-center justify-center mb-5">
            <svg className="w-9 h-9 text-red-600 dark:text-red-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </div>
        )}

        <h1 className="text-2xl font-bold text-[var(--text-0)] mb-2">
          {ok ? `${typeLabel} 发布成功` : `${typeLabel} 发布失败`}
        </h1>
        {ok ? (
          <p className="text-sm text-[var(--text-2)] leading-relaxed">
            {name ? (
              <>
                资源 <code className="font-mono text-[var(--text-0)]">{name}</code> 已进入审核流程,管理员通过后即可在列表展示。
              </>
            ) : (
              "资源已提交,等待管理员审核。"
            )}
          </p>
        ) : (
          <p className="text-sm text-red-600 dark:text-red-400 leading-relaxed">
            {message || "发布过程出现错误,请稍后重试。"}
          </p>
        )}

        <div className="mt-8 flex items-center justify-center gap-3 flex-wrap">
          {ok && name && (
            <Link
              href={`${TYPE_DETAIL_PATH[type]}/${name}`}
              className="px-5 py-2.5 rounded-full bg-[#0F0F0F] text-[#FAF6F0] text-[13px] font-semibold hover:opacity-90 transition no-underline"
            >
              查看资源 →
            </Link>
          )}
          <Link
            href={TYPE_PUBLISH_PATH[type] || "/publish"}
            className="px-5 py-2.5 rounded-full border border-[var(--border)] text-[var(--text-1)] text-[13px] font-medium hover:bg-[var(--bg-muted)] transition no-underline"
          >
            {ok ? "再发布一个" : "重新发布"}
          </Link>
          <Link
            href="/publish"
            className="px-5 py-2.5 rounded-full text-[var(--text-2)] text-[13px] font-medium hover:text-[var(--text-0)] transition no-underline"
          >
            返回发布页
          </Link>
        </div>
      </div>
    </main>
  );
}

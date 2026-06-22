"use client";

import Link from "next/link";
import { McpForm, EMPTY_MCP_FORM } from "@/components/admin/McpForm";
import { AuthGuard } from "@/components/auth/AuthGuard";

export default function PublishMcpPage() {
  return (
    <AuthGuard requireAdmin>
      <main className="max-w-3xl mx-auto px-6 md:px-10 py-10">
        <Link
          href="/publish"
          className="text-sm text-[var(--text-3)] hover:text-[var(--text-1)] mb-4 inline-block"
        >
          ← 返回发布页
        </Link>
        <McpForm mode="create" initial={EMPTY_MCP_FORM} />
      </main>
    </AuthGuard>
  );
}

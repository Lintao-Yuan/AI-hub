"use client";

import Link from "next/link";
import { AppForm } from "@/components/admin/AppForm";
import { AuthGuard } from "@/components/auth/AuthGuard";

export default function PublishAppPage() {
  return (
    <AuthGuard requireAdmin>
      <main className="max-w-3xl mx-auto px-6 md:px-10 py-10">
        <Link
          href="/publish"
          className="text-sm text-[var(--text-3)] hover:text-[var(--text-1)] mb-4 inline-block"
        >
          ← 返回发布页
        </Link>
        <h1 className="text-2xl font-bold text-[var(--text-0)] mb-1">新增应用</h1>
        <p className="text-sm text-[var(--text-2)] mb-6">
          录入一个内网 Web 系统链接,所有登录用户在 /apps 即可看到并点击打开。
        </p>
        <AppForm initial={null} />
      </main>
    </AuthGuard>
  );
}

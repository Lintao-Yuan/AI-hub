"use client";

import { AppForm } from "@/components/admin/AppForm";

export default function AdminNewAppPage() {
  return (
    <div className="px-6 md:px-10 py-6">
      <h1 className="text-2xl font-bold text-[var(--text-0)] mb-1">新增应用</h1>
      <p className="text-sm text-[var(--text-2)] mb-6">
        录入一个内网 Web 系统链接,所有登录用户在 /apps 即可看到并点击打开。
      </p>
      <AppForm initial={null} />
    </div>
  );
}

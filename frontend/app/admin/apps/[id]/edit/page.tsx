"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { InternalApp } from "@/lib/types";
import { AppForm } from "@/components/admin/AppForm";

export default function AdminEditAppPage({
  params,
}: {
  params: { id: string };
}) {
  const { id } = params;
  const [app, setApp] = useState<InternalApp | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        // admin 列表里按 id 查不方便,这里通过列表全量拉一次找到 id 对应的 name 再 GET 详情
        const list = await api.get<{ items: InternalApp[] }>(`/api/admin/apps?page_size=200`);
        const found = list.items.find((a) => a.id === Number(id));
        if (!found) {
          setError("未找到该应用");
          return;
        }
        setApp(found);
      } catch (e: any) {
        setError(e?.message || "加载失败");
      } finally {
        setLoading(false);
      }
    })();
  }, [id]);

  if (loading) return <div className="px-6 py-12 text-[var(--text-3)]">加载中…</div>;
  if (error) return <div className="px-6 py-12 text-red-500">{error}</div>;

  return (
    <div className="px-6 md:px-10 py-6">
      <h1 className="text-2xl font-bold text-[var(--text-0)] mb-1">
        编辑应用 — {app!.display_name}
      </h1>
      <p className="text-sm text-[var(--text-2)] mb-6">
        修改后,本次变更说明会作为一条记录追加到「变更记录」展示给所有用户。
      </p>
      <AppForm initial={app} />
    </div>
  );
}

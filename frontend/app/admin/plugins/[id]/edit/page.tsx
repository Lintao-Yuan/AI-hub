"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { api } from "@/lib/api";
import {
  PluginForm,
  pluginToFormState,
  type PluginFormState,
} from "@/components/admin/PluginForm";
import type { Plugin } from "@/lib/types";

export default function AdminPluginEditPage() {
  const params = useParams();
  const id = Number(params.id);

  const [initial, setInitial] = useState<PluginFormState | null>(null);
  const [originalName, setOriginalName] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<{ items: Plugin[] }>("/api/plugin?page_size=100&status=all&view=all")
      .then((d) => {
        const p = d.items.find((x) => x.id === id);
        if (!p) {
          setError(`Plugin id=${id} 不存在`);
          return;
        }
        setOriginalName(p.name);
        setInitial(pluginToFormState(p));
      })
      .catch((e) => setError(e.message));
  }, [id]);

  if (error) {
    return <div className="max-w-3xl text-red-500 text-sm">{error}</div>;
  }
  if (!initial) {
    return <div className="max-w-3xl text-[var(--text-3)] text-sm">加载中...</div>;
  }
  return (
    <PluginForm
      mode="edit"
      initial={initial}
      resourceId={id}
      originalName={originalName}
    />
  );
}

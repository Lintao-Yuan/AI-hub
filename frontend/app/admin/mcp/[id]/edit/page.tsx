"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { api } from "@/lib/api";
import { McpForm, mcpToFormState, type McpFormState } from "@/components/admin/McpForm";
import type { Mcp } from "@/lib/types";

export default function AdminMcpEditPage() {
  const params = useParams();
  const id = Number(params.id);

  const [initial, setInitial] = useState<McpFormState | null>(null);
  const [originalName, setOriginalName] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // List by page_size=200, find by id (admin endpoint returns all incl. drafts)
    api.get<{ items: Mcp[] }>("/api/mcp?page_size=100&status=all&view=all")
      .then((d) => {
        const m = d.items.find((x) => x.id === id);
        if (!m) {
          setError(`MCP id=${id} 不存在`);
          return;
        }
        setOriginalName(m.name);
        setInitial(mcpToFormState(m));
      })
      .catch((e) => setError(e.message));
  }, [id]);

  if (error) {
    return <div className="max-w-3xl text-red-500 text-sm">{error}</div>;
  }
  if (!initial) {
    return <div className="max-w-3xl text-[var(--text-3)] text-sm">加载中...</div>;
  }
  return <McpForm mode="edit" initial={initial} resourceId={id} originalName={originalName} />;
}

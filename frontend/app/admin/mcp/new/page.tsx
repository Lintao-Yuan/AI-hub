"use client";

import { McpForm, EMPTY_MCP_FORM } from "@/components/admin/McpForm";

export default function AdminMcpNewPage() {
  return <McpForm mode="create" initial={EMPTY_MCP_FORM} />;
}

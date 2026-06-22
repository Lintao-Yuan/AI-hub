"use client";

import { useState } from "react";

export function InstallCommand({ name }: { name: string }) {
  const [copied, setCopied] = useState(false);
  const command = `npx hubhct add ${name}`;

  const copy = async () => {
    await navigator.clipboard.writeText(command);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="flex items-center gap-2 bg-[var(--code-bg)] border border-[var(--border)] rounded-lg px-4 py-3">
      <code className="font-mono text-sm text-[var(--text-2)] flex-1">
        <span className="text-[var(--accent)]">npx hubhct</span> add {name}
      </code>
      <button
        onClick={copy}
        className="text-[var(--text-3)] hover:text-[var(--text-1)] transition-colors flex-shrink-0"
        title="Copy to clipboard"
      >
        {copied ? (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="20 6 9 17 4 12"/></svg>
        ) : (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
        )}
      </button>
    </div>
  );
}

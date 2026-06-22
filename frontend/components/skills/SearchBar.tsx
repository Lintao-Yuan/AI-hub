"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function SearchBar() {
  const [query, setQuery] = useState("");
  const router = useRouter();

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim()) {
      router.push(`/?q=${encodeURIComponent(query.trim())}`);
    }
  };

  return (
    <form onSubmit={handleSearch} className="max-w-[540px] mx-auto flex gap-2">
      <div className="relative flex-1">
        <svg className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-[var(--text-3)]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索 Skill..."
          className="w-full h-12 rounded-[10px] bg-[var(--bg-surface)] border border-[var(--border)] pl-12 pr-4 text-[15px] text-[var(--text-1)] font-body placeholder:text-[var(--text-3)] placeholder:font-light outline-none focus:border-[var(--accent)] focus:ring-[3px] focus:ring-[var(--accent-soft)] transition-all"
        />
      </div>
      <button
        type="submit"
        className="h-12 px-6 rounded-[10px] bg-[var(--text-0)] text-[var(--bg-page)] text-sm font-medium hover:opacity-85 transition-opacity"
      >
        搜索
      </button>
    </form>
  );
}

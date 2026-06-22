"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";

interface AdminUserRow {
  id: number;
  name: string;
  en_name: string | null;
  email: string | null;
  job_title: string | null;
}

interface Props {
  /** 当前作者 id */
  value: number | null;
  /** 当前作者显示名(用于初始展示,不命中搜索结果时也能看到) */
  initialName?: string | null;
  onChange: (id: number, name: string) => void;
  /** 占位文案 */
  placeholder?: string;
}

/**
 * 管理员用的作者选择器 — 通过 /api/admin/users?search=... 实时搜索数据库用户。
 * 仅在 admin edit 表单中使用。
 */
export function AuthorPicker({ value, initialName, onChange, placeholder = "搜索姓名/邮箱..." }: Props) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AdminUserRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [currentName, setCurrentName] = useState<string>(initialName || "");
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setCurrentName(initialName || "");
  }, [initialName]);

  // debounce search
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const data = await api.get<{ items: AdminUserRow[] }>(
          `/api/admin/users?page_size=20${q.trim() ? `&search=${encodeURIComponent(q.trim())}` : ""}`,
        );
        setItems(data.items || []);
      } catch {
        setItems([]);
      } finally {
        setLoading(false);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [q, open]);

  // close on outside click
  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  const pick = (u: AdminUserRow) => {
    setCurrentName(u.name);
    onChange(u.id, u.name);
    setOpen(false);
    setQ("");
  };

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center justify-between gap-2 rounded-lg bg-[var(--bg-muted)] border border-[var(--border)] px-3 py-2 text-sm text-left hover:border-[var(--accent)]"
      >
        <span className="truncate">
          {currentName ? (
            <>
              <span className="text-[var(--text-0)]">{currentName}</span>
              {value !== null && (
                <span className="ml-2 text-[var(--text-3)]">#{value}</span>
              )}
            </>
          ) : (
            <span className="text-[var(--text-3)]">未设置作者</span>
          )}
        </span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-[var(--text-3)] shrink-0"><polyline points="6 9 12 15 18 9" /></svg>
      </button>

      {open && (
        <div className="absolute z-20 mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] shadow-lg">
          <div className="p-2 border-b border-[var(--border)]">
            <input
              autoFocus
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={placeholder}
              className="w-full px-2.5 py-1.5 rounded-md bg-[var(--bg-muted)] border border-[var(--border)] text-sm outline-none focus:border-[var(--accent)]"
            />
          </div>
          <ul className="max-h-64 overflow-y-auto py-1">
            {loading && (
              <li className="px-3 py-2 text-xs text-[var(--text-3)]">加载中...</li>
            )}
            {!loading && items.length === 0 && (
              <li className="px-3 py-2 text-xs text-[var(--text-3)]">无匹配用户</li>
            )}
            {!loading && items.map((u) => (
              <li key={u.id}>
                <button
                  type="button"
                  onClick={() => pick(u)}
                  className={`w-full text-left px-3 py-1.5 text-sm hover:bg-[var(--bg-muted)] ${
                    u.id === value ? "bg-[var(--accent-soft)] text-[var(--accent)]" : ""
                  }`}
                >
                  <div className="flex items-baseline gap-2">
                    <span className="font-medium text-[var(--text-0)]">{u.name}</span>
                    {u.en_name && <span className="text-[11px] text-[var(--text-3)]">{u.en_name}</span>}
                    <span className="ml-auto text-[10px] text-[var(--text-3)]">#{u.id}</span>
                  </div>
                  {(u.email || u.job_title) && (
                    <div className="text-[11px] text-[var(--text-3)] truncate">
                      {u.job_title}{u.job_title && u.email ? " · " : ""}{u.email}
                    </div>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

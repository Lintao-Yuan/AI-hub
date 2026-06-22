"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ChangeEvent,
} from "react";
import { createPortal } from "react-dom";
import { api } from "@/lib/api";

interface UserHit {
  id: number;
  open_id: string;
  name: string;
  avatar_url: string | null;
}

interface Props {
  /**
   * 显示文本,纯净的 `@名字 ...`,不含 `<at>` 标记。
   * 父组件 onChange 接到的就是这个干净的字符串。
   */
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  rows?: number;
  disabled?: boolean;
  className?: string;
  maxLength?: number;
}

export interface MentionTextareaHandle {
  focus: () => void;
  /**
   * 扩展为后端格式:把 textarea 中的 `@名字` 替换成 `@<at id="ou_xxx">名字</at>`。
   * 提交时调用一次,把展示版扩展成持久化版,后端正则解析 mentioned_open_ids。
   * 同名优先最近一次选中的(组件内部 mentions map 维护)。
   * 文本里没绑过 open_id 的 `@xxx` 保留为普通文本(无 @ 效果)。
   */
  toServerFormat: () => string;
}

/**
 * @ 提及输入框 — 抄 oversea_projects 的 Vue 版改写。
 *
 * 设计要点(方案 A):
 * - textarea 永远显示 `@名字`(干净文本),用户看不到 `<at>` markup
 * - 选中候选时,内部 mentions map 记录 `名字 → open_id`
 * - 提交前调 toServerFormat() 把 `@名字` 还原成 `@<at id="ou_xxx">名字</at>`
 */
export const MentionTextarea = forwardRef<MentionTextareaHandle, Props>(function MentionTextarea(
  { value, onChange, placeholder, rows = 3, disabled, className, maxLength },
  ref,
) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [results, setResults] = useState<UserHit[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [open, setOpen] = useState(false);
  const [dropdownStyle, setDropdownStyle] = useState<CSSProperties>({});
  const startPosRef = useRef(-1);
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 名字 → open_id 映射(同名只保留最后一次)。useRef 不引发 re-render。
  const mentionsRef = useRef<Map<string, string>>(new Map());

  useImperativeHandle(ref, () => ({
    focus: () => textareaRef.current?.focus(),
    toServerFormat: () => {
      // 找出每个 @名字,如果在 map 里 → 替换;否则原样保留
      const map = mentionsRef.current;
      if (map.size === 0) return value;
      // 按名字长度倒序匹配,避免短名字吃掉长名字(@张三 vs @张三丰)
      const names = Array.from(map.keys()).sort((a, b) => b.length - a.length);
      let out = value;
      for (const name of names) {
        const oid = map.get(name);
        if (!oid) continue;
        // 替换"@名字"边界:后面跟空格 / 标点 / 字符串末尾(非中文/字母/数字)
        const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        // 用全局正则,但每次只看 @ + 名字这块
        const re = new RegExp(`@${escaped}(?![\\w\\u4e00-\\u9fa5])`, "g");
        out = out.replace(re, `@<at id="${oid}">${name}</at>`);
      }
      return out;
    },
  }));

  const closeDropdown = useCallback(() => {
    setOpen(false);
    setResults([]);
    setActiveIdx(0);
    startPosRef.current = -1;
  }, []);

  const searchUsers = useCallback(async (q: string) => {
    try {
      const data = await api.get<UserHit[]>(`/api/users/search?q=${encodeURIComponent(q)}`);
      setResults(data.slice(0, 8));
      setActiveIdx(0);
      setOpen(data.length > 0);
    } catch {
      closeDropdown();
    }
  }, [closeDropdown]);

  const updateDropdownPosition = useCallback((el: HTMLTextAreaElement, currentValue: string) => {
    const text = (currentValue || "").slice(0, startPosRef.current);
    const mirror = document.createElement("div");
    const style = getComputedStyle(el);
    mirror.style.cssText = `position:absolute;visibility:hidden;white-space:pre-wrap;word-wrap:break-word;overflow:hidden;width:${style.width};font:${style.font};padding:${style.padding};border:${style.border};line-height:${style.lineHeight};letter-spacing:${style.letterSpacing}`;
    mirror.textContent = text;
    const marker = document.createElement("span");
    marker.textContent = "@";
    mirror.appendChild(marker);
    document.body.appendChild(mirror);
    const markerRect = marker.getBoundingClientRect();
    const mirrorRect = mirror.getBoundingClientRect();
    document.body.removeChild(mirror);

    const elRect = el.getBoundingClientRect();
    const offsetX = markerRect.left - mirrorRect.left;
    const offsetY = markerRect.top - mirrorRect.top - el.scrollTop;
    setDropdownStyle({
      position: "fixed",
      top: `${elRect.top + offsetY + 22}px`,
      left: `${elRect.left + offsetX}px`,
      zIndex: 9999,
    });
  }, []);

  function onInput(e: ChangeEvent<HTMLTextAreaElement>) {
    const v = e.target.value;
    onChange(v);
    const pos = e.target.selectionStart ?? v.length;
    const text = v.slice(0, pos);
    const m = text.match(/@([^@\s<]{0,20})$/);
    if (m) {
      startPosRef.current = pos - m[0].length;
      const query = m[1];
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
      searchTimerRef.current = setTimeout(() => searchUsers(query), 200);
      updateDropdownPosition(e.target, v);
    } else {
      closeDropdown();
    }
  }

  function selectUser(u: UserHit) {
    const el = textareaRef.current;
    if (!el) return;
    const before = value.slice(0, startPosRef.current);
    const cursorEnd = el.selectionStart ?? startPosRef.current;
    const after = value.slice(cursorEnd);
    // 插入纯净的 @名字 + 末尾空格
    const insert = `@${u.name} `;
    const next = before + insert + after;
    // 记录映射,提交时还原
    mentionsRef.current.set(u.name, u.open_id);
    onChange(next);
    closeDropdown();
    requestAnimationFrame(() => {
      const pos = before.length + insert.length;
      el.setSelectionRange(pos, pos);
      el.focus();
    });
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (!open || results.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIdx((i) => (i + 1) % results.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIdx((i) => (i - 1 + results.length) % results.length);
    } else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      selectUser(results[activeIdx]);
    } else if (e.key === "Escape") {
      closeDropdown();
    }
  }

  useEffect(() => () => {
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
  }, []);

  // value 清空时一并清掉 mentions(发送成功后父组件会清 value)
  useEffect(() => {
    if (!value) {
      mentionsRef.current.clear();
      closeDropdown();
    }
  }, [value, closeDropdown]);

  return (
    <div className="relative w-full">
      <textarea
        ref={textareaRef}
        value={value}
        placeholder={placeholder}
        rows={rows}
        disabled={disabled}
        maxLength={maxLength}
        onChange={onInput}
        onKeyDown={onKeyDown}
        className={
          className ??
          "w-full rounded-lg bg-[var(--bg-muted)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text-1)] placeholder:text-[var(--text-3)] outline-none focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)] transition-all resize-none"
        }
      />
      {open && results.length > 0 && typeof document !== "undefined" && createPortal(
        <div
          style={dropdownStyle}
          className="w-60 max-h-72 overflow-y-auto bg-[var(--bg-surface)] border border-[var(--border)] rounded-xl shadow-lg py-1"
        >
          {results.map((u, i) => (
            <button
              key={u.open_id}
              type="button"
              onMouseDown={(e) => { e.preventDefault(); selectUser(u); }}
              onMouseEnter={() => setActiveIdx(i)}
              className={`w-full flex items-center gap-2 px-3 py-1.5 text-sm text-left transition-colors ${
                i === activeIdx ? "bg-[var(--bg-muted)]" : ""
              }`}
            >
              {u.avatar_url ? (
                <img src={u.avatar_url} alt={u.name} className="w-6 h-6 rounded-full object-cover" />
              ) : (
                <span className="w-6 h-6 rounded-full bg-indigo-100 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-300 text-xs font-bold flex items-center justify-center">
                  {u.name.charAt(0).toUpperCase()}
                </span>
              )}
              <span className="text-[var(--text-1)]">{u.name}</span>
            </button>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
});

'use client';

/**
 * 列表页"我的部门视图 / 全平台视图"切换器。
 *
 * - 默认 mine: 只显示 public + 我部门可见的资源
 * - all: 显示全平台所有资源 (跨部门浏览)
 *
 * 选择会持久化到 localStorage,下次进同类页面记得上次选项。
 */
export type DeptViewMode = 'mine' | 'all';

export interface DeptViewToggleProps {
  value: DeptViewMode;
  onChange: (mode: DeptViewMode) => void;
  className?: string;
}

export function DeptViewToggle({
  value,
  onChange,
  className = '',
}: DeptViewToggleProps) {
  return (
    <div
      className={`inline-flex items-center gap-1 rounded-md border bg-white p-0.5 text-xs ${className}`}
      role="tablist"
      aria-label="部门视图切换"
    >
      <button
        type="button"
        role="tab"
        aria-selected={value === 'mine'}
        onClick={() => onChange('mine')}
        className={`px-3 py-1 rounded ${
          value === 'mine'
            ? 'bg-gray-900 text-white'
            : 'text-gray-600 hover:bg-gray-50'
        }`}
      >
        我的部门
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={value === 'all'}
        onClick={() => onChange('all')}
        className={`px-3 py-1 rounded ${
          value === 'all'
            ? 'bg-gray-900 text-white'
            : 'text-gray-600 hover:bg-gray-50'
        }`}
      >
        全平台
      </button>
    </div>
  );
}

const STORAGE_KEY = 'skillshub.deptView';

export function loadDeptView(defaultMode: DeptViewMode = 'mine'): DeptViewMode {
  if (typeof window === 'undefined') return defaultMode;
  const v = window.localStorage.getItem(STORAGE_KEY);
  return v === 'all' || v === 'mine' ? v : defaultMode;
}

export function saveDeptView(mode: DeptViewMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // localStorage 满了 / 隐私模式 — 不致命
  }
}

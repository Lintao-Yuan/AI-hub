'use client';

import { useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { DeptTreeSelect, getAncestorIds } from '@/components/ui/DeptTreeSelect';
import type { DepartmentNode } from '@/lib/types';

/**
 * 部门可见范围选择器 (v3,三级树):
 *  - 树形多选,父子级联(勾父=勾自己+所有后代)
 *  - 「全选」= 勾全所有 L1 部门(11 个) = 等同全员可见
 *  - 「清空」= 清掉所有选择(后端校验:internal 资源必须 ≥1 部门)
 */
export interface DeptScopeSelectorProps {
  value: number[];
  onChange: (deptIds: number[]) => void;
  disabled?: boolean;
  className?: string;
}

export function DeptScopeSelector({
  value,
  onChange,
  disabled,
  className = '',
}: DeptScopeSelectorProps) {
  const { user } = useAuth();
  const [depts, setDepts] = useState<DepartmentNode[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api
      .get<DepartmentNode[]>('/api/departments')
      .then((d) => setDepts(d || []))
      .catch(() => setDepts([]))
      .finally(() => setLoading(false));
  }, []);

  const level1Ids = useMemo(
    () => depts.filter((d) => d.level === 1).map((d) => d.id),
    [depts]
  );
  const allL1Selected = level1Ids.length > 0
    && level1Ids.every((id) => value.includes(id));

  // 默认展开用户所在 L1 链路
  const defaultExpanded = useMemo(
    () => getAncestorIds(depts, user?.department_id ?? user?.level1_dept_id ?? null),
    [depts, user?.department_id, user?.level1_dept_id]
  );

  const selectAll = () => onChange(level1Ids);
  const clearAll = () => onChange([]);

  return (
    <div className={`space-y-2 ${className}`}>
      <div className="flex items-center justify-between text-sm">
        <div className="text-[var(--text-2)]">
          可见部门 <span className="text-red-500">*</span>
          <span className="ml-2 text-xs text-[var(--text-3)]">
            勾父级 = 自动勾全后代;全选 = 全员可见
          </span>
        </div>
        <div className="flex gap-2 text-xs">
          <button
            type="button"
            onClick={selectAll}
            disabled={disabled || loading || level1Ids.length === 0}
            className="px-2 py-1 rounded border border-[var(--border)] hover:bg-[var(--bg-muted)] disabled:opacity-50"
          >
            全选
          </button>
          <button
            type="button"
            onClick={clearAll}
            disabled={disabled || value.length === 0}
            className="px-2 py-1 rounded border border-[var(--border)] hover:bg-[var(--bg-muted)] disabled:opacity-50"
          >
            清空
          </button>
        </div>
      </div>

      <div className="border rounded-md p-2 bg-gray-50">
        {loading ? (
          <div className="text-xs text-gray-500 px-1 py-2">加载部门列表中…</div>
        ) : depts.length === 0 ? (
          <div className="text-xs text-gray-500 px-1 py-2">
            没有部门数据,请管理员先到"组织同步(飞书)"同步一次。
          </div>
        ) : (
          <DeptTreeSelect
            mode="multi"
            depts={depts}
            value={value}
            onChange={onChange}
            defaultExpandedIds={defaultExpanded}
            disabled={disabled}
            maxHeight={360}
          />
        )}
        {!loading && depts.length > 0 && (
          <div className="pt-2 mt-2 border-t text-xs text-gray-600">
            {allL1Selected
              ? `已勾全 ${level1Ids.length} 个一级部门 · 等同全员可见`
              : value.length === 0
                ? '未选任何部门 · 仅自己可见'
                : `已选 ${value.length} 个部门(含上下级)· 仅勾选部门成员能看到`}
          </div>
        )}
      </div>
    </div>
  );
}

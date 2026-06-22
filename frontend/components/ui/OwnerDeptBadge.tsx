'use client';

/**
 * OwnerDeptBadge — 详情页"所属部门"标签。
 *
 * 从 resource.visible_dept_ids 推断"主部门",并显示完整路径(L1 / L2 / L3):
 *   - 取 visible_dept_ids 中 level 最大的那一个作为主部门(L3 > L2 > L1)
 *   - 沿 parent_id 向上拼出完整路径,如 "研发部 / 基建 / AI 效能"
 *   - 若多个同 level,取 id 最小那个(稳定)
 *   - 若 visible_dept_ids 等价于"全员可见"(勾全 11 个 L1),不显示
 *   - 若空,不显示
 */

import { useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';
import type { DepartmentNode } from '@/lib/types';

interface Props {
  visibleDeptIds?: number[] | null;
  className?: string;
}

export function OwnerDeptBadge({ visibleDeptIds, className = '' }: Props) {
  const [depts, setDepts] = useState<DepartmentNode[]>([]);

  useEffect(() => {
    api.get<DepartmentNode[]>('/api/departments').then((d) => setDepts(d || [])).catch(() => {});
  }, []);

  const info = useMemo(() => {
    if (!visibleDeptIds || visibleDeptIds.length === 0 || depts.length === 0) return null;

    // 判定全员可见:visible 等于(或覆盖)所有 L1 的集合
    const l1Ids = depts.filter((d) => d.level === 1).map((d) => d.id);
    const isAllPublic =
      l1Ids.length > 0 &&
      l1Ids.every((id) => visibleDeptIds.includes(id)) &&
      visibleDeptIds.length === l1Ids.length;
    if (isAllPublic) return null;

    const map = new Map(depts.map((d) => [d.id, d]));
    const matched = visibleDeptIds
      .map((id) => map.get(id))
      .filter((d): d is DepartmentNode => !!d)
      .sort((a, b) => (b.level - a.level) || (a.id - b.id));
    if (matched.length === 0) return null;

    // 主部门完整路径(L1 / L2 / L3)
    const main = matched[0];
    const path: string[] = [];
    let cur: DepartmentNode | undefined = main;
    const seen = new Set<number>();
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      path.unshift(cur.name);
      cur = cur.parent_id ? map.get(cur.parent_id) : undefined;
    }
    return { pathText: path.join(' / '), allNames: matched.map((d) => d.name) };
  }, [visibleDeptIds, depts]);

  if (!info) return null;

  return (
    <span
      className={`inline-flex items-center text-[12px] px-2 py-0.5 rounded border border-[var(--border)] text-[var(--text-2)] bg-[var(--bg-muted)] whitespace-nowrap ${className}`}
      title={info.allNames.length > 1 ? `所属部门:${info.allNames.join('、')}` : `所属部门:${info.pathText}`}
    >
      {info.pathText}
    </span>
  );
}

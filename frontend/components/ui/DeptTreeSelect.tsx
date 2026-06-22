'use client';

/**
 * DeptTreeSelect — 三级部门树选择器(L1 → L2 → L3),受控组件。
 *
 * 两种模式:
 *   - mode="multi"  → value: number[],多选,父子级联(勾父=勾自己+后代)
 *   - mode="single" → value: number|null,单选(radio 样式),无级联
 *
 * 默认展开:用户所在 L1 链路。其他 L1 默认折叠。
 */

import { useEffect, useMemo, useState } from 'react';
import type { DepartmentNode } from '@/lib/types';

interface TreeNode extends DepartmentNode {
  children: TreeNode[];
  descendants: number[]; // 含自身
}

function buildTree(flat: DepartmentNode[]): TreeNode[] {
  const map = new Map<number, TreeNode>();
  flat.forEach((d) => map.set(d.id, { ...d, children: [], descendants: [d.id] }));
  const roots: TreeNode[] = [];
  // 第一遍:挂 children
  flat.forEach((d) => {
    const node = map.get(d.id)!;
    if (d.parent_id && map.has(d.parent_id)) {
      map.get(d.parent_id)!.children.push(node);
    } else {
      roots.push(node);
    }
  });
  // 第二遍:自底向上回填 descendants
  const visit = (n: TreeNode): number[] => {
    const ids: number[] = [n.id];
    n.children.forEach((c) => ids.push(...visit(c)));
    n.descendants = ids;
    return ids;
  };
  roots.forEach(visit);
  // 按 id 稳定排序
  const sortRec = (n: TreeNode) => {
    n.children.sort((a, b) => a.id - b.id);
    n.children.forEach(sortRec);
  };
  roots.sort((a, b) => a.id - b.id);
  roots.forEach(sortRec);
  return roots;
}

type CheckState = 'unchecked' | 'checked' | 'indeterminate';

function computeMultiState(node: TreeNode, selected: Set<number>): CheckState {
  const total = node.descendants.length;
  const hit = node.descendants.reduce((acc, id) => acc + (selected.has(id) ? 1 : 0), 0);
  if (hit === 0) return 'unchecked';
  if (hit === total) return 'checked';
  return 'indeterminate';
}

export interface DeptTreeSelectMultiProps {
  mode: 'multi';
  depts: DepartmentNode[];
  value: number[];
  onChange: (ids: number[]) => void;
  defaultExpandedIds?: number[];
  disabled?: boolean;
  className?: string;
  maxHeight?: number;
}

export interface DeptTreeSelectSingleProps {
  mode: 'single';
  depts: DepartmentNode[];
  value: number | null;
  onChange: (id: number | null) => void;
  defaultExpandedIds?: number[];
  disabled?: boolean;
  className?: string;
  maxHeight?: number;
  /** 在单选模式下,顶部追加一个"我的部门"快捷项 */
  myDeptId?: number | null;
  myDeptName?: string | null;
  onPickMine?: () => void;
}

export type DeptTreeSelectProps = DeptTreeSelectMultiProps | DeptTreeSelectSingleProps;

export function DeptTreeSelect(props: DeptTreeSelectProps) {
  const { depts, defaultExpandedIds, disabled, className = '', maxHeight = 360 } = props;
  const tree = useMemo(() => buildTree(depts), [depts]);
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set(defaultExpandedIds ?? []));

  // 当 defaultExpandedIds 变化(例如用户信息加载后)时,合并到 expanded
  useEffect(() => {
    if (!defaultExpandedIds || defaultExpandedIds.length === 0) return;
    setExpanded((prev) => {
      const next = new Set(prev);
      defaultExpandedIds.forEach((id) => next.add(id));
      return next;
    });
  }, [defaultExpandedIds]);

  const toggleExpand = (id: number) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderNode = (node: TreeNode, depth: number): React.ReactNode => {
    const hasChildren = node.children.length > 0;
    const isExpanded = expanded.has(node.id);
    const indentPx = depth * 16;

    if (props.mode === 'multi') {
      const selected = new Set(props.value);
      const state = computeMultiState(node, selected);
      const onToggle = () => {
        if (disabled) return;
        const next = new Set(selected);
        if (state === 'checked') {
          // 取消自身 + 所有后代
          node.descendants.forEach((id) => next.delete(id));
        } else {
          // 选自身 + 所有后代
          node.descendants.forEach((id) => next.add(id));
        }
        props.onChange(Array.from(next));
      };
      return (
        <div key={node.id}>
          <div
            className="flex items-center gap-1.5 py-1 px-1 rounded hover:bg-[var(--bg-muted)] text-sm"
            style={{ paddingLeft: 4 + indentPx }}
          >
            {hasChildren ? (
              <button
                type="button"
                onClick={() => toggleExpand(node.id)}
                className="w-4 h-4 inline-flex items-center justify-center text-[var(--text-3)] hover:text-[var(--text-1)]"
                aria-label={isExpanded ? '折叠' : '展开'}
              >
                {isExpanded ? '▾' : '▸'}
              </button>
            ) : (
              <span className="w-4 h-4 inline-block" />
            )}
            <label className="flex items-center gap-1.5 cursor-pointer flex-1 min-w-0">
              <input
                type="checkbox"
                checked={state === 'checked'}
                ref={(el) => {
                  if (el) el.indeterminate = state === 'indeterminate';
                }}
                onChange={onToggle}
                disabled={disabled}
                className="shrink-0"
              />
              <span className="truncate">{node.name}</span>
              {hasChildren && (
                <span className="text-[10px] text-[var(--text-3)] shrink-0">
                  ({node.descendants.length - 1})
                </span>
              )}
            </label>
          </div>
          {hasChildren && isExpanded && (
            <div>{node.children.map((c) => renderNode(c, depth + 1))}</div>
          )}
        </div>
      );
    }

    // single 模式
    const isSel = props.value === node.id;
    return (
      <div key={node.id}>
        <div
          className={`flex items-center gap-1.5 py-1 px-1 rounded text-sm ${
            isSel ? 'bg-[var(--bg-muted)] text-[var(--text-0)] font-medium' : 'hover:bg-[var(--bg-muted)]'
          }`}
          style={{ paddingLeft: 4 + indentPx }}
        >
          {hasChildren ? (
            <button
              type="button"
              onClick={() => toggleExpand(node.id)}
              className="w-4 h-4 inline-flex items-center justify-center text-[var(--text-3)] hover:text-[var(--text-1)]"
              aria-label={isExpanded ? '折叠' : '展开'}
            >
              {isExpanded ? '▾' : '▸'}
            </button>
          ) : (
            <span className="w-4 h-4 inline-block" />
          )}
          <button
            type="button"
            onClick={() => !disabled && props.onChange(node.id)}
            className="text-left flex-1 min-w-0 truncate cursor-pointer"
            disabled={disabled}
          >
            {node.name}
          </button>
        </div>
        {hasChildren && isExpanded && (
          <div>{node.children.map((c) => renderNode(c, depth + 1))}</div>
        )}
      </div>
    );
  };

  return (
    <div className={`overflow-y-auto ${className}`} style={{ maxHeight }}>
      {props.mode === 'single' && props.myDeptId != null && (
        <div
          className={`flex items-center gap-1.5 py-1 px-1 rounded text-sm border-b border-[var(--divider)] mb-1 ${
            props.value === null ? 'bg-[var(--bg-muted)] text-[var(--text-0)] font-medium' : 'hover:bg-[var(--bg-muted)]'
          }`}
        >
          <span className="w-4 h-4 inline-block" />
          <button
            type="button"
            onClick={() => {
              if (props.onPickMine) props.onPickMine();
              else props.onChange(null);
            }}
            className="text-left flex-1 min-w-0 truncate cursor-pointer"
          >
            {props.myDeptName ?? '我的部门'}
            <span className="ml-1.5 text-[10px] text-[var(--text-3)]">(默认)</span>
          </button>
        </div>
      )}
      {tree.map((root) => renderNode(root, 0))}
    </div>
  );
}

/** 工具:从扁平部门列表中,给定一个 dept id,返回其祖先链(含自身)的 id 集合,用于默认展开 */
export function getAncestorIds(depts: DepartmentNode[], deptId: number | null | undefined): number[] {
  if (!deptId) return [];
  const map = new Map(depts.map((d) => [d.id, d]));
  const chain: number[] = [];
  let cur: number | null | undefined = deptId;
  const seen = new Set<number>();
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    chain.push(cur);
    const node = map.get(cur);
    cur = node?.parent_id ?? null;
  }
  return chain;
}

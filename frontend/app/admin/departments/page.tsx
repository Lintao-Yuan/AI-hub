"use client";

import { useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Skeleton } from "@/components/ui/Skeleton";
import { api } from "@/lib/api";

interface Department {
  id: number;
  name: string;
  feishu_dept_id: string;
  parent_id: number | null;
  level: number;
  status: string;
}

interface TreeNode extends Department {
  children: TreeNode[];
}

/** 把扁平部门数组按 parent_id 组装成森林 */
function buildForest(items: Department[]): TreeNode[] {
  const byId = new Map<number, TreeNode>();
  for (const d of items) byId.set(d.id, { ...d, children: [] });

  const roots: TreeNode[] = [];
  for (const node of byId.values()) {
    if (node.parent_id != null && byId.has(node.parent_id)) {
      byId.get(node.parent_id)!.children.push(node);
    } else {
      // 没有 parent 或 parent 不在数据集 → 顶级
      roots.push(node);
    }
  }

  const cmp = (a: TreeNode, b: TreeNode) => a.id - b.id;
  const sortRec = (n: TreeNode) => {
    n.children.sort(cmp);
    n.children.forEach(sortRec);
  };
  roots.sort(cmp);
  roots.forEach(sortRec);
  return roots;
}

export default function AdminDepartmentsPage() {
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());

  useEffect(() => {
    api
      .get<{ items: Department[] }>("/api/admin/departments")
      .then((data) => setDepartments(data.items))
      .catch(() => setDepartments([]))
      .finally(() => setLoading(false));
  }, []);

  const forest = useMemo(() => buildForest(departments), [departments]);

  // 数据加载完默认把所有有子节点的部门折起来
  useEffect(() => {
    if (forest.length === 0) return;
    const all = new Set<number>();
    const walk = (n: TreeNode) => {
      if (n.children.length) {
        all.add(n.id);
        n.children.forEach(walk);
      }
    };
    forest.forEach(walk);
    setCollapsed(all);
  }, [forest]);

  const counts = useMemo(() => {
    const c = { l1: 0, l2: 0, l3: 0 };
    for (const d of departments) {
      if (d.level === 1) c.l1++;
      else if (d.level === 2) c.l2++;
      else if (d.level === 3) c.l3++;
    }
    return c;
  }, [departments]);

  const toggle = (id: number) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });

  const expandAll = () => setCollapsed(new Set());
  const collapseAll = () => {
    const all = new Set<number>();
    const walk = (n: TreeNode) => {
      if (n.children.length) {
        all.add(n.id);
        n.children.forEach(walk);
      }
    };
    forest.forEach(walk);
    setCollapsed(all);
  };

  /** 计算可见行(收起的节点隐藏其子树) */
  const visibleRows = useMemo(() => {
    const rows: { node: TreeNode; depth: number; isLast: boolean[] }[] = [];
    const walk = (n: TreeNode, depth: number, isLast: boolean[]) => {
      rows.push({ node: n, depth, isLast });
      if (collapsed.has(n.id)) return;
      n.children.forEach((c, i) =>
        walk(c, depth + 1, [...isLast, i === n.children.length - 1]),
      );
    };
    forest.forEach((r, i) => walk(r, 0, [i === forest.length - 1]));
    return rows;
  }, [forest, collapsed]);

  return (
    <div>
      <div className="flex items-end justify-between mb-6 gap-4">
        <div>
          <h1 className="font-display text-[28px] text-[var(--text-0)] mb-1">部门管理</h1>
          <p className="text-[var(--text-2)] text-sm font-light">
            飞书同步的部门数据(只读),按上下级关系树形展示。
          </p>
        </div>
        {!loading && departments.length > 0 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={expandAll}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[var(--border)] text-[var(--text-2)] hover:bg-[var(--bg-muted)] transition-colors"
            >
              全部展开
            </button>
            <button
              type="button"
              onClick={collapseAll}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[var(--border)] text-[var(--text-2)] hover:bg-[var(--bg-muted)] transition-colors"
            >
              全部收起
            </button>
          </div>
        )}
      </div>

      {!loading && departments.length > 0 && (
        <div className="flex items-center gap-5 mb-5 text-[12.5px] text-[var(--text-2)]">
          <span>
            共 <span className="font-semibold text-[var(--text-0)]">{departments.length}</span> 个部门
          </span>
          <span className="text-[var(--border)]">·</span>
          <span>
            L1 <span className="font-semibold text-[var(--text-0)]">{counts.l1}</span>
          </span>
          <span>
            L2 <span className="font-semibold text-[var(--text-0)]">{counts.l2}</span>
          </span>
          {counts.l3 > 0 && (
            <span>
              L3 <span className="font-semibold text-[var(--text-0)]">{counts.l3}</span>
            </span>
          )}
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          {[...Array(5)].map((_, i) => (
            <Skeleton key={i} className="h-12 w-full rounded-lg" />
          ))}
        </div>
      ) : departments.length === 0 ? (
        <div className="text-center py-12 text-[var(--text-3)] border border-dashed border-[var(--border)] rounded-xl">
          暂无部门数据,请先执行飞书同步
        </div>
      ) : (
        <div className="bg-[var(--bg-surface)] border border-[var(--border)] rounded-xl overflow-hidden">
          {/* 表头 */}
          <div className="grid grid-cols-[64px_1fr_80px_320px_72px] gap-4 px-4 py-2.5 bg-[var(--bg-muted)] text-[11px] uppercase tracking-wider text-[var(--text-3)] font-medium border-b border-[var(--border)]">
            <span>编号</span>
            <span>部门名称</span>
            <span>级别</span>
            <span>飞书 ID</span>
            <span>状态</span>
          </div>

          {/* 行 */}
          {visibleRows.map(({ node, depth, isLast }, idx) => {
            const hasChildren = node.children.length > 0;
            const isCollapsed = collapsed.has(node.id);
            const isLastRow = idx === visibleRows.length - 1;
            return (
              <div
                key={node.id}
                className={`grid grid-cols-[64px_1fr_80px_320px_72px] gap-4 px-4 py-2 items-center text-[13.5px] hover:bg-[var(--bg-hover)] transition-colors ${
                  isLastRow ? "" : "border-b border-[var(--divider)]"
                } ${depth === 0 ? "py-2.5" : ""}`}
              >
                <span className="font-mono text-xs text-[var(--text-3)]">{node.id}</span>
                <div className="flex items-center min-w-0">
                  {/* 缩进 — 祖先层级的虚线竖向引导,本层留 spacer */}
                  {isLast.slice(0, -1).map((last, i) => (
                    <span
                      key={i}
                      className={`inline-block w-5 h-5 shrink-0 ml-1 ${
                        last ? "" : "border-l border-dashed border-[var(--border)]"
                      }`}
                    />
                  ))}
                  {depth > 0 && <span className="inline-block w-5 shrink-0" />}
                  {/* 展开/收起按钮 */}
                  {hasChildren ? (
                    <button
                      type="button"
                      onClick={() => toggle(node.id)}
                      aria-label={isCollapsed ? "展开" : "收起"}
                      className="inline-flex items-center justify-center w-4 h-4 rounded hover:bg-[var(--bg-muted)] text-[var(--text-2)] mr-1.5 shrink-0"
                    >
                      <svg
                        width="10"
                        height="10"
                        viewBox="0 0 10 10"
                        className={`transition-transform ${isCollapsed ? "" : "rotate-90"}`}
                      >
                        <path
                          d="M3 1l4 4-4 4"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.6"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </button>
                  ) : (
                    <span className="inline-block w-4 mr-1.5 shrink-0" />
                  )}
                  <span
                    className={`truncate ${
                      depth === 0
                        ? "font-medium text-[var(--text-0)]"
                        : depth === 1
                          ? "text-[var(--text-1)]"
                          : "text-[var(--text-2)]"
                    }`}
                  >
                    {node.name}
                  </span>
                  {hasChildren && (
                    <span className="ml-2 text-[11px] font-normal text-[var(--text-3)] shrink-0">
                      {node.children.length} 个子部门
                    </span>
                  )}
                </div>
                <span>
                  <Badge variant={node.level === 1 ? "accent" : "default"}>
                    {node.level === 1
                      ? "一级"
                      : node.level === 2
                        ? "二级"
                        : node.level === 3
                          ? "三级"
                          : `${node.level} 级`}
                  </Badge>
                </span>
                <span className="font-mono text-[11.5px] text-[var(--text-3)] truncate">
                  {node.feishu_dept_id}
                </span>
                <span>
                  <Badge variant={node.status === "active" ? "success" : "default"}>
                    {node.status === "active" ? "活跃" : node.status}
                  </Badge>
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

'use client';

/**
 * DeptCascader — 三级部门级联选择器(悬浮展开,气泡分离风格)。
 *
 * 交互:
 *   - 悬浮 L1 行 → 右侧自动浮出 L2 面板
 *   - 悬浮 L2 行 → 右侧自动浮出 L3 面板
 *   - 点击任意行名 → 选中该部门并关闭(由父级 onChange 处理)
 *
 * 视觉:奶油白底气泡卡(#FBF8F1) + 软琥珀选中(#FEF3C7) + 左侧 3px 琥珀竖条。
 *      选中态会在祖先链上同时显示(L3 选中时,L2/L1 父级也高亮)。
 */

import { useMemo } from 'react';
import type { DepartmentNode } from '@/lib/types';

interface Props {
  depts: DepartmentNode[];
  value: number | null;
  onChange: (id: number | null) => void;
  showAllOption?: boolean;
  allOptionActive?: boolean;
  onSelectAllOption?: () => void;
}

const PANEL =
  'rounded-[14px] py-2 bg-white/95 dark:bg-zinc-900/96 backdrop-blur-md ' +
  'shadow-[0_1px_2px_rgba(0,0,0,0.04),0_18px_44px_-18px_rgba(0,0,0,0.16),0_0_0_1px_rgba(24,24,27,0.08)] ' +
  'dark:shadow-[0_1px_2px_rgba(0,0,0,0.28),0_18px_44px_-18px_rgba(0,0,0,0.42),0_0_0_1px_rgba(255,255,255,0.06)]';
const ROW =
  'group flex items-center text-sm transition-colors mx-1 rounded-[9px] relative whitespace-nowrap ' +
  "before:absolute before:left-[7px] before:top-1/2 before:-translate-y-1/2 " +
  'before:w-[3px] before:h-[16px] before:rounded-[3px] before:transition-all before:content-[""] before:bg-transparent';

function rowCls(selected: boolean): string {
  if (selected) {
    return (
      `${ROW} bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 font-semibold ` +
      'before:!bg-zinc-500 before:!h-[20px] before:!shadow-[0_0_0_3px_rgba(113,113,122,0.14)]'
    );
  }
  return (
    `${ROW} text-zinc-700 dark:text-zinc-200 ` +
    'hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-50'
  );
}

function arrowCls(highlighted: boolean): string {
  return highlighted
    ? 'pl-1 pr-3 py-1.5 text-[18px] leading-none text-zinc-600 dark:text-zinc-300 opacity-80'
    : 'pl-1 pr-3 py-1.5 text-[18px] leading-none text-zinc-400 dark:text-zinc-500';
}

export function DeptCascader({
  depts,
  value,
  onChange,
  showAllOption = false,
  allOptionActive = false,
  onSelectAllOption,
}: Props) {
  const map = useMemo(() => new Map(depts.map((d) => [d.id, d])), [depts]);
  const childrenOf = useMemo(() => {
    const m = new Map<number, DepartmentNode[]>();
    depts.forEach((d) => {
      if (d.parent_id) {
        const arr = m.get(d.parent_id) ?? [];
        arr.push(d);
        m.set(d.parent_id, arr);
      }
    });
    m.forEach((arr) => arr.sort((a, b) => a.id - b.id));
    return m;
  }, [depts]);

  const l1 = useMemo(
    () => depts.filter((d) => d.level === 1).sort((a, b) => a.id - b.id),
    [depts]
  );

  // 选中节点的祖先链(用于父级行也高亮)
  const ancestorChain = useMemo(() => {
    const out = new Set<number>();
    if (!value) return out;
    let cur: DepartmentNode | undefined = map.get(value);
    while (cur) {
      out.add(cur.id);
      cur = cur.parent_id ? map.get(cur.parent_id) : undefined;
    }
    return out;
  }, [value, map]);

  const isOn = (id: number) => ancestorChain.has(id);

  return (
    <div className="relative">
      {/* L1 column — 第一列加「切换查看部门」title */}
      <div className={`${PANEL} w-[164px] py-2`}>
        {showAllOption && onSelectAllOption && (
          <>
            <div className={rowCls(allOptionActive)}>
              <span
                className="flex-1 pl-[18px] pr-3 py-1.5 truncate cursor-pointer"
                onClick={onSelectAllOption}
              >
                全公司
              </span>
            </div>
            <div className="mx-3 my-2 h-px bg-zinc-200 dark:bg-zinc-800" />
          </>
        )}
        <div className="px-3 pt-1 pb-2 text-[10.5px] font-semibold tracking-[0.12em] uppercase text-zinc-400 dark:text-zinc-500">
          切换查看部门
        </div>
        {l1.map((d1) => {
          const l2 = childrenOf.get(d1.id) ?? [];
          const has2 = l2.length > 0;
          return (
            <div key={d1.id} className="group/l1 relative">
              <div className={rowCls(isOn(d1.id))}>
                <span
                  className="flex-1 pl-[18px] pr-2 py-1.5 truncate cursor-pointer"
                  onClick={() => onChange(d1.id)}
                >
                  {d1.name}
                </span>
                {has2 && <span className={arrowCls(isOn(d1.id))}>›</span>}
              </div>

              {/* L2 flyout — hover L1 时浮出,紧贴父级右侧 */}
              {has2 && (
                <div className="hidden group-hover/l1:block absolute left-full top-0 z-10">
                  <div className={`${PANEL} w-[164px] py-2`}>
                    {l2.map((d2) => {
                      const l3 = childrenOf.get(d2.id) ?? [];
                      const has3 = l3.length > 0;
                      return (
                        <div key={d2.id} className="group/l2 relative">
                          <div className={rowCls(isOn(d2.id))}>
                            <span
                              className="flex-1 pl-[18px] pr-2 py-1.5 truncate cursor-pointer"
                              onClick={() => onChange(d2.id)}
                            >
                              {d2.name}
                            </span>
                            {has3 && <span className={arrowCls(isOn(d2.id))}>›</span>}
                          </div>

                          {/* L3 flyout */}
                          {has3 && (
                            <div className="hidden group-hover/l2:block absolute left-full top-0 z-20">
                              <div className={`${PANEL} w-[156px] py-2`}>
                                {l3.map((d3) => (
                                  <div key={d3.id} className={rowCls(isOn(d3.id))}>
                                    <span
                                      className="flex-1 pl-[18px] pr-3 py-1.5 truncate cursor-pointer"
                                      onClick={() => onChange(d3.id)}
                                    >
                                      {d3.name}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

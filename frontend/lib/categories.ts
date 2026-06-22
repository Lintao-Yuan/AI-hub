/**
 * 资源统一分类 — Skill / MCP / Plugin / App 共用。
 * 对应后端 backend/app/utils/categories.py,改一处必须同步另一处。
 *
 * v4 分类(2026-05):5 大类,按"用户场景"归并,大类边界清晰。
 *   研发 / 文档与设计 / 数据 / 办公业务 / 其他
 */
export const RESOURCE_CATEGORIES = [
  "研发",
  "文档与设计",
  "数据",
  "办公业务",
  "其他",
] as const;

export type ResourceCategory = (typeof RESOURCE_CATEGORIES)[number];

// v3 (11 类) → v4 (5 类) 的归并映射。
// DB 已经跑过 015 migration 一次性 UPDATE,这里仅做读时兜底。
const LEGACY_V3_TO_V4: Record<string, ResourceCategory> = {
  编码开发: "研发",
  测试调试: "研发",
  DevOps: "研发",
  "AI 构建": "研发",
  文档写作: "文档与设计",
  设计多媒体: "文档与设计",
  数据分析: "数据",
  办公协作: "办公业务",
  项目研发: "办公业务",
  业务系统: "办公业务",
};

// v2 七分类 → v3 中间形态,再走 V3→V4
const LEGACY_V2_TO_V3: Record<string, string> = {
  飞书集成: "办公协作",
  代码生成: "编码开发",
  效率工具: "其他",
};

// v1 五分类 → v3 中间形态
const LEGACY_V1_TO_V3: Record<string, string> = {
  研发: "编码开发",
  办公: "办公协作",
  数据: "数据分析",
  集成: "办公协作",
  // "其他" 直接保留
};

export function normaliseCategory(c: string | null | undefined): ResourceCategory | null {
  if (!c) return null;
  const trimmed = c.trim();
  if (!trimmed) return null;
  if ((RESOURCE_CATEGORIES as readonly string[]).includes(trimmed)) {
    return trimmed as ResourceCategory;
  }
  // v3 11 类 → v4 5 类
  if (LEGACY_V3_TO_V4[trimmed]) return LEGACY_V3_TO_V4[trimmed];
  // v2/v1 → 先归一化到 v3,再 → v4
  const v3 = LEGACY_V2_TO_V3[trimmed] ?? LEGACY_V1_TO_V3[trimmed];
  if (v3 && LEGACY_V3_TO_V4[v3]) return LEGACY_V3_TO_V4[v3];
  return null;
}

// 列表页/详情页徽章配色 — 统一为单一中性色体系
export const CATEGORY_BADGE: Record<ResourceCategory, string> = {
  研发: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200",
  文档与设计: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200",
  数据: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200",
  办公业务: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200",
  其他: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200",
};

// 列表页 chip 上的小 emoji
export const CATEGORY_EMOJI: Record<ResourceCategory, string> = {
  研发: "•",
  文档与设计: "•",
  数据: "•",
  办公业务: "•",
  其他: "•",
};

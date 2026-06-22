/**
 * 统一的分类徽章 — 在 list 行、详情页、/me、admin 列表都用它。
 *
 * 输入随便给(可能是新 v3 值、旧 v2 值、英文上游值),内部 normaliseCategory 兜底。
 * 归一不到 11 类的(包括 null/空)→ 不渲染,返回 null。
 *
 * 这样确保色 + 文案 + 边距 + 圆角全站一致。新人加一个引用方就别再手写 inline class 了。
 */
import { CATEGORY_BADGE, normaliseCategory, type ResourceCategory } from "@/lib/categories";

interface Props {
  value: string | null | undefined;
  size?: "sm" | "md";
}

export function CategoryBadge({ value, size = "md" }: Props) {
  const cat = normaliseCategory(value);
  if (!cat) return null;
  const padding = size === "sm" ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-1 text-xs";
  return (
    <span
      className={`inline-flex items-center font-medium rounded-md ${padding} ${CATEGORY_BADGE[cat as ResourceCategory]}`}
    >
      {cat}
    </span>
  );
}

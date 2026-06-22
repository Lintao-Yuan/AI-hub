/**
 * stripMarkdown — 把 markdown 语法字符剥掉,留纯文本。
 *
 * 用于列表卡片描述、Open Graph 摘要等不能渲染富文本的展示位:用户在编辑里写
 * `[飞书文档](https://...)` 这种,这里渲染成 `飞书文档`,而不是把 `[` 和 `](...)`
 * 直接秀给用户看。覆盖最常见的语法,不追求完整 markdown 解析。
 */
export function stripMarkdown(s: string | null | undefined): string {
  if (!s) return "";
  return s
    // 图片 ![alt](url) → alt
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
    // 链接 [text](url) → text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    // 加粗 **text** / __text__ → text
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    // 斜体 *text* / _text_ → text
    .replace(/(?<![*_])([*_])(.+?)\1(?![*_])/g, "$2")
    // inline 代码 `code` → code
    .replace(/`+([^`]+)`+/g, "$1")
    // 标题 # ## ### 开头
    .replace(/^#{1,6}\s+/gm, "")
    // 引用 > 开头
    .replace(/^>\s+/gm, "")
    // 列表前缀 - / * / +
    .replace(/^[\-*+]\s+/gm, "")
    // 有序列表 1. 2. 等
    .replace(/^\d+\.\s+/gm, "")
    // 多空行 / 换行 → 单空格
    .replace(/\s*\n+\s*/g, " ")
    .trim();
}

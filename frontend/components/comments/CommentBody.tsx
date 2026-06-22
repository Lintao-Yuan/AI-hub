"use client";

/**
 * 评论内容渲染:
 * - 把持久化的 `@<at id="ou_xxx">名字</at>` 转成蓝色 chip
 * - 简化 Markdown:**粗体**、*斜体*、[链接](url)、换行
 * - 不允许图片 / 标题 / 代码块 / 表格(精简版)
 */

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

interface Props {
  content: string;
}

const AT_RE = /@<at\s+id="(ou_[A-Za-z0-9_-]+)"[^>]*>([^<]+)<\/at>/g;

function transformAtTags(raw: string): string {
  // 转成 markdown 自带的强调:`**@名字**`,渲染时蓝字加粗,既简单又不需要扩展 Plugin
  // (避免了 @ chip 自定义节点的复杂性,同时保留可读性)
  return (raw || "").replace(AT_RE, (_, _id, name) => `**@${name}**`);
}

export function CommentBody({ content }: Props) {
  if (!content) return null;
  const transformed = transformAtTags(content);
  return (
    <div className="prose prose-sm max-w-none text-[var(--text-1)] leading-relaxed
                    prose-p:my-1 prose-strong:text-indigo-600 prose-a:text-indigo-600
                    prose-a:underline-offset-2 dark:prose-strong:text-indigo-400 dark:prose-a:text-indigo-400">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        disallowedElements={["img", "h1", "h2", "h3", "h4", "h5", "h6", "code", "pre", "table", "blockquote", "hr"]}
        unwrapDisallowed
        components={{
          a({ href, children }) {
            // 强制外链 + nofollow,防钓鱼
            return (
              <a href={href} target="_blank" rel="noopener noreferrer nofollow">
                {children}
              </a>
            );
          },
        }}
      >
        {transformed}
      </ReactMarkdown>
    </div>
  );
}

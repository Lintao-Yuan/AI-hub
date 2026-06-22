"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

interface MarkdownRendererProps {
  content: string;
  /**
   * 把相对链接(./xxx 或 xxx/yyy.md)前缀成 linkBase + path。
   * 不动外链 / 邮箱 / 锚点 / 站内绝对路径(以 / 开头)。
   * 示例:linkBase="/skills/vxlab/files/"  →  references/foo.md → /skills/vxlab/files/references/foo.md
   */
  linkBase?: string;
}

function isExternalOrAnchor(href: string): boolean {
  if (!href) return true;
  if (href.startsWith("#")) return true;
  if (href.startsWith("mailto:") || href.startsWith("tel:")) return true;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(href)) return true; // http(s)://, ftp:// 等
  if (href.startsWith("/")) return true; // 站内绝对路径,不重写
  return false;
}

function rewriteHref(href: string, linkBase: string): string {
  let p = href;
  if (p.startsWith("./")) p = p.slice(2);
  // 简单合并,linkBase 末尾保证有 /
  const base = linkBase.endsWith("/") ? linkBase : linkBase + "/";
  return base + p;
}

export function MarkdownRenderer({ content, linkBase }: MarkdownRendererProps) {
  const components = linkBase
    ? {
        a({ href, children, ...rest }: { href?: string; children?: React.ReactNode } & Record<string, unknown>) {
          if (!href || isExternalOrAnchor(href)) {
            return <a href={href} {...rest}>{children}</a>;
          }
          return <a href={rewriteHref(href, linkBase)} {...rest}>{children}</a>;
        },
      }
    : undefined;

  return (
    <div className="markdown-content">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components as never}>
        {content}
      </ReactMarkdown>
    </div>
  );
}

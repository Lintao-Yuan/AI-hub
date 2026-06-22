"use client";

import { useEffect, useRef } from "react";
import mermaid from "mermaid";

let initialized = false;
let counter = 0;

function ensureInit() {
  if (initialized) return;
  initialized = true;
  mermaid.initialize({
    startOnLoad: false,
    theme: "default",
    securityLevel: "loose",
    fontFamily: "inherit",
  });
}

export function Mermaid({ code }: { code: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const idRef = useRef(`mmd-${++counter}-${Date.now().toString(36)}`);

  useEffect(() => {
    ensureInit();
    let cancelled = false;
    (async () => {
      try {
        const { svg } = await mermaid.render(idRef.current, code);
        if (!cancelled && ref.current) ref.current.innerHTML = svg;
      } catch (e) {
        if (!cancelled && ref.current) {
          ref.current.innerHTML = `<pre style="color:var(--danger);font-size:12px">Mermaid 渲染失败: ${
            e instanceof Error ? e.message : String(e)
          }</pre>`;
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [code]);

  return <div ref={ref} className="my-3" />;
}

/**
 * Copy a URL or text to clipboard with HTTP-context fallback.
 * Returns true on success.
 *
 * Use shareLink() instead when you want toast feedback wired in.
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return fallbackCopy(text);
    }
  }
  return fallbackCopy(text);
}

function fallbackCopy(text: string): boolean {
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

/** Build the public detail URL for a resource. */
export function buildShareUrl(type: "skill" | "mcp" | "plugin", name: string): string {
  if (typeof window === "undefined") return `/${type === "plugin" ? "plugins" : type}/${name}`;
  const path = type === "plugin" ? "plugins" : type === "mcp" ? "mcp" : "skills";
  return `${window.location.origin}/${path}/${name}`;
}

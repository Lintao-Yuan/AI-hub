"use client";

/**
 * RefreshExpiryBanner — 检测本地 refresh_token 是否即将/已经过期。
 *
 * 触发条件:
 * - 剩余 < 7 天:友善 amber 提示,建议尽快重新登录
 * - 已过期:更显眼的 amber/red 提示,告知 hctctl 用户去终端运行 hctctl auth login
 *
 * 设计上是 best-effort 提示,关闭后 sessionStorage 记一下,本次浏览器会话不再弹。
 * 每次新开 tab 重新评估,避免用户错过。
 */

import { useEffect, useState } from "react";

function decodeJwtExp(token: string): number | null {
  try {
    const payload = token.split(".")[1];
    if (!payload) return null;
    const b64 = payload.replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const obj = JSON.parse(atob(padded));
    return typeof obj.exp === "number" ? obj.exp : null;
  } catch {
    return null;
  }
}

const DISMISS_KEY = "skills_hub_expiry_banner_dismissed";
const WARN_DAYS = 7;

export function RefreshExpiryBanner() {
  const [daysLeft, setDaysLeft] = useState<number | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (sessionStorage.getItem(DISMISS_KEY) === "1") return;
    const rt = localStorage.getItem("skills_hub_refresh_token");
    if (!rt) return;
    const exp = decodeJwtExp(rt);
    if (exp === null) return;
    const d = Math.floor((exp - Date.now() / 1000) / 86400);
    if (d < WARN_DAYS) setDaysLeft(d);
  }, []);

  if (daysLeft === null) return null;

  const expired = daysLeft < 0;
  const dismiss = () => {
    sessionStorage.setItem(DISMISS_KEY, "1");
    setDaysLeft(null);
  };

  return (
    <div
      className={
        expired
          ? "bg-amber-100 border-b border-amber-300 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100 dark:border-amber-700"
          : "bg-amber-50 border-b border-amber-200 text-amber-900 dark:bg-amber-900/20 dark:text-amber-100 dark:border-amber-800"
      }
    >
      <div className="max-w-6xl mx-auto px-6 md:px-10 py-2 flex items-center justify-between gap-4 text-[13px]">
        <div className="flex items-center gap-2 min-w-0">
          <span aria-hidden>⚠</span>
          <span className="truncate">
            {expired ? (
              <>
                登录已过期。请退出后重新登录;若你使用 <code className="px-1 py-0.5 rounded bg-amber-200/60 dark:bg-amber-800/60 text-[12px]">hctctl</code> CLI,在终端运行 <code className="px-1 py-0.5 rounded bg-amber-200/60 dark:bg-amber-800/60 text-[12px]">hctctl auth login</code> 同步。
              </>
            ) : (
              <>
                登录将在 {daysLeft} 天后过期。建议重新登录;若使用 <code className="px-1 py-0.5 rounded bg-amber-200/60 dark:bg-amber-800/60 text-[12px]">hctctl</code> CLI,再跑一次 <code className="px-1 py-0.5 rounded bg-amber-200/60 dark:bg-amber-800/60 text-[12px]">hctctl auth login</code>。
              </>
            )}
          </span>
        </div>
        <button
          onClick={dismiss}
          className="text-amber-700 hover:text-amber-900 dark:text-amber-300 dark:hover:text-amber-100 text-[12px] shrink-0"
          aria-label="关闭提示"
        >
          ✕
        </button>
      </div>
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/lib/auth";

const SS_KEY = "skillshub.tutorialDismissed.session";

/**
 * 登录后全局教程弹窗。
 * 仅当后端判定该用户仍需要教程时显示,且在当前浏览器会话内关闭后不再重复弹出。
 */
export function InstallTutorialHint() {
  const pathname = usePathname();
  const { user, loading } = useAuth();
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (loading) return;
    if (pathname === "/docs/cli") {
      setShow(false);
      return;
    }
    if (!user?.should_show_hctctl_tutorial) {
      setShow(false);
      return;
    }
    try {
      const dismissed = window.sessionStorage.getItem(SS_KEY);
      setShow(!dismissed);
    } catch {
      setShow(true);
    }
  }, [user?.should_show_hctctl_tutorial, loading, pathname]);

  const dismiss = () => {
    try {
      window.sessionStorage.setItem(SS_KEY, "1");
    } catch { /* ignore */ }
    setShow(false);
  };

  if (!show) return null;

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={dismiss}
    >
      <div
        className="bg-[var(--bg-surface)] rounded-[24px] shadow-[0_10px_40px_rgba(0,0,0,0.18),0_24px_80px_rgba(0,0,0,0.18)] max-w-xl w-full p-0 relative border border-amber-300/70 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-gradient-to-r from-amber-100 via-orange-50 to-amber-100 dark:from-amber-900/40 dark:via-orange-900/20 dark:to-amber-900/40 border-b border-amber-200/70 dark:border-amber-700/40 px-6 py-4">
          <div className="inline-flex items-center gap-2 rounded-full bg-[#B45309] text-white px-3 py-1 text-[11px] font-bold tracking-[0.12em] uppercase shadow-sm">
            安装前必看
          </div>
        </div>

        <button
          type="button"
          onClick={dismiss}
          className="absolute top-4 right-4 w-9 h-9 rounded-full bg-white/80 dark:bg-black/20 hover:bg-white dark:hover:bg-black/30 flex items-center justify-center text-[var(--text-2)] text-lg border border-black/5 dark:border-white/10"
          aria-label="关闭提示"
        >
          ×
        </button>

        <div className="p-6 sm:p-7">
          <div className="flex items-start gap-4 pr-10">
            <div className="mt-0.5 flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 text-2xl shadow-[0_8px_20px_rgba(245,158,11,0.35)]">
              ⚠️
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-[22px] leading-8 font-bold text-[var(--text-0)] mb-2">
                必须先安装 hctctl
              </h2>
              <p className="text-[15px] text-[var(--text-1)] leading-7 mb-4">
                如果没有先安装并登录 hctctl，<strong className="text-red-600 dark:text-red-400">你将无法安装本系统里的 Skill、MCP、Plugin 等资源</strong>。请先完成 hctctl 的安装与登录，再回来继续使用 HCT Hub。
              </p>

              <div className="rounded-2xl bg-gradient-to-br from-amber-50 to-orange-50 dark:from-amber-900/20 dark:to-orange-900/10 border border-amber-200 dark:border-amber-800 px-4 py-4 mb-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.6)]">
                <div className="text-[14px] font-bold text-amber-800 dark:text-amber-300 mb-2 tracking-[0.08em] uppercase">
                  请先完成这 3 步
                </div>
                <ol className="list-decimal pl-5 text-[14px] text-[var(--text-1)] space-y-1.5 leading-6">
                  <li>先阅读 hctctl 使用教程</li>
                  <li>安装 hctctl 并执行登录</li>
                  <li>完成后再回来安装你需要的资源</li>
                </ol>
              </div>

              <div className="flex flex-col sm:flex-row gap-3 justify-end">
                <button
                  type="button"
                  onClick={dismiss}
                  className="px-4 py-2.5 rounded-xl text-sm font-medium border border-[var(--border)] text-[var(--text-2)] hover:bg-[var(--bg-muted)] transition-colors"
                >
                  稍后再说
                </button>
                <Link
                  href="/docs/cli"
                  target="_blank"
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 text-white text-sm font-semibold hover:from-amber-600 hover:to-orange-600 transition-colors text-center shadow-[0_10px_24px_rgba(245,158,11,0.28)]"
                >
                  查看使用教程
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

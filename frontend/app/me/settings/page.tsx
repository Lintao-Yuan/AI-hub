"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * 评论通知已经合并进了 /profile?tab=preferences。
 * 老链接(包括外发邮件 / 旧浏览器书签)落到这里,自动跳过去。
 */
export default function SettingsRedirect() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/profile?tab=preferences");
  }, [router]);
  return (
    <div className="max-w-3xl mx-auto px-6 py-12 text-[var(--text-3)] text-sm">
      正在跳转到偏好设置...
    </div>
  );
}

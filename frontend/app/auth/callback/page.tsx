"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { setToken, setRefreshToken } from "@/lib/api";
import { Suspense } from "react";

function CallbackContent() {
  const searchParams = useSearchParams();
  const [error, setError] = useState("");

  useEffect(() => {
    const token = searchParams.get("token") || searchParams.get("access_token");
    const refresh = searchParams.get("refresh_token");
    if (token) {
      setToken(token);
      if (refresh) setRefreshToken(refresh);
      // 强制整页刷新，让 AuthProvider 重新挂载并读取 token
      window.location.href = "/";
      return;
    }

    const code = searchParams.get("code");
    if (!code) {
      setError("未收到授权码");
      return;
    }

    setError("正在处理认证...");
  }, [searchParams]);

  if (error) {
    return (
      <div className="min-h-[calc(100vh-120px)] flex items-center justify-center">
        <div className="text-center">
          <p className="text-[var(--text-2)] mb-4">{error}</p>
          <a href="/auth/login" className="text-[var(--accent)] text-sm">返回登录</a>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[calc(100vh-120px)] flex items-center justify-center">
      <div className="text-center">
        <div className="w-8 h-8 border-2 border-[var(--accent)] border-t-transparent rounded-full animate-spin mx-auto mb-4" />
        <p className="text-[var(--text-2)]">认证中...</p>
      </div>
    </div>
  );
}

export default function CallbackPage() {
  return (
    <Suspense fallback={<div className="min-h-[calc(100vh-120px)] flex items-center justify-center"><p className="text-[var(--text-2)]">加载中...</p></div>}>
      <CallbackContent />
    </Suspense>
  );
}

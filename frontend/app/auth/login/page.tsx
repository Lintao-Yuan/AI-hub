"use client";

export default function LoginPage() {
  const handleLogin = () => {
    window.location.href = "/api/auth/feishu";
  };

  return (
    <div className="min-h-[calc(100vh-120px)] flex items-center justify-center px-10">
      <div className="max-w-[400px] w-full text-center">
        <h1 className="font-display text-[40px] text-[var(--text-0)] italic mb-3">HCT Hub</h1>
        <p className="text-[var(--text-2)] font-light mb-8">登录以浏览、安装和发布 AI 资源(Skills · MCP · Plugins)。</p>

        <button
          onClick={handleLogin}
          className="w-full flex items-center justify-center gap-3 h-12 rounded-xl bg-[#3370FF] text-white text-sm font-medium hover:bg-[#2860E0] transition-colors"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8z"/><path d="M11 7h2v6h-2zm0 8h2v2h-2z"/></svg>
          飞书登录
        </button>

        <p className="text-[12px] text-[var(--text-3)] mt-6">
          仅限内部使用。通过飞书 OAuth 认证。
        </p>
      </div>
    </div>
  );
}

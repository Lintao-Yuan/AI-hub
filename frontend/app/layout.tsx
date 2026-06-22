import type { Metadata } from "next";
import { Providers } from "./providers";
import { Navbar } from "@/components/layout/Navbar";
import { RefreshExpiryBanner } from "@/components/layout/RefreshExpiryBanner";
import { FeedbackGroupButton } from "@/components/layout/FeedbackGroupButton";
import { InstallTutorialHint } from "@/components/ui/InstallTutorialHint";
import "./globals.css";

export const metadata: Metadata = {
  title: "HCT Hub — 团队共享的 AI 资源中心",
  description: "Skills · MCP · Plugins,内部团队共享 AI 资源,一键安装到 Claude Code、Codex 等 Agent。",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <body className="font-body">
        <Providers>
          <RefreshExpiryBanner />
          <InstallTutorialHint />
          <Navbar />
          <main className="min-h-[calc(100vh-60px)]">{children}</main>
          <FeedbackGroupButton />
        </Providers>
      </body>
    </html>
  );
}

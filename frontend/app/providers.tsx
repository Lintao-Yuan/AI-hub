"use client";

import { ThemeProvider } from "next-themes";
import { AuthProvider } from "@/lib/auth";
import { ToastProvider } from "@/components/ui/Toast";
import { ScopeProvider } from "@/lib/scopeContext";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false}>
      <AuthProvider>
        <ScopeProvider>
          <ToastProvider>
            {children}
          </ToastProvider>
        </ScopeProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

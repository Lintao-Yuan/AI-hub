/**
 * cliBootstrap — 给 hctctl:// payload 注入用户当前的 access + refresh token,
 * 让 CLI 第一次被调起时自动写入 ~/.hctctl/credentials.json,无需用户跑 auth login。
 *
 * - 用户已登录 → 返回完整 bootstrap;CLI 接到后 saveTokens 覆盖本地 creds
 * - 用户未登录 → 返回 undefined,payload 不含 bootstrap 字段(CLI 行为退化为旧版,
 *   依赖本地 creds 或提示 auth login)
 */
export interface CliBootstrap {
  access_token: string;
  refresh_token?: string;
}

export function getCliBootstrap(): CliBootstrap | undefined {
  if (typeof window === "undefined") return undefined;
  const access = window.localStorage.getItem("skills_hub_token");
  if (!access) return undefined;
  const refresh = window.localStorage.getItem("skills_hub_refresh_token") || undefined;
  return { access_token: access, refresh_token: refresh };
}

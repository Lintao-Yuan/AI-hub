export const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:10030";

const TOKEN_KEY = "skills_hub_token";
const REFRESH_KEY = "skills_hub_refresh_token";

function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function getRefreshToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(REFRESH_KEY);
}

export function setToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token);
}

export function setRefreshToken(token: string): void {
  localStorage.setItem(REFRESH_KEY, token);
}

export function clearToken(): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(REFRESH_KEY);
}

/** 用 refresh_token 换新 access_token,成功写入 localStorage 并返回新 access。失败返回 null。 */
async function tryRefresh(): Promise<string | null> {
  const rt = getRefreshToken();
  if (!rt) return null;
  try {
    const resp = await fetch(`${API_BASE}/api/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: rt }),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as { access_token: string };
    setToken(data.access_token);
    return data.access_token;
  } catch {
    return null;
  }
}

async function rawRequest(path: string, options: RequestInit, token: string | null): Promise<Response> {
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string> || {}),
  };
  if (!(options.body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  return fetch(`${API_BASE}${path}`, { ...options, headers });
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  let token = getToken();
  let resp = await rawRequest(path, options, token);

  // 401 + 有 refresh_token → 自动续期一次后重试
  if (resp.status === 401 && getRefreshToken() && !path.startsWith("/api/auth/refresh")) {
    const newToken = await tryRefresh();
    if (newToken) {
      resp = await rawRequest(path, options, newToken);
    } else {
      clearToken();
      throw new Error("Unauthorized");
    }
  }

  if (resp.status === 401) {
    clearToken();
    throw new Error("Unauthorized");
  }

  if (resp.status === 204) {
    return undefined as T;
  }

  if (!resp.ok) {
    const err = await resp.json().catch(() => ({ detail: "Request failed" }));
    let msg: string;
    if (typeof err.detail === "string") {
      msg = err.detail;
    } else if (Array.isArray(err.detail)) {
      // FastAPI validation errors: [{loc, msg, type}, ...]
      msg = err.detail
        .map((e: any) => `${(e.loc || []).join(".")}: ${e.msg}`)
        .join("; ");
    } else {
      msg = `HTTP ${resp.status}`;
    }
    throw new Error(msg);
  }

  return resp.json();
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "POST", body: body ? JSON.stringify(body) : undefined }),
  patch: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "PATCH", body: body ? JSON.stringify(body) : undefined }),
  delete: <T>(path: string) => request<T>(path, { method: "DELETE" }),
  upload: <T>(path: string, formData: FormData) =>
    request<T>(path, { method: "POST", body: formData }),
};

// HTTP client for the community & chat platform API. Shares the token and base URL with the marketplace client.
export const API_URL: string =
  import.meta.env.VITE_API_URL || (import.meta.env.PROD ? "/api" : "http://localhost:3000/api");

export const WS_URL: string = (() => {
  if (import.meta.env.VITE_WS_URL) return import.meta.env.VITE_WS_URL;
  if (API_URL.startsWith("http")) return API_URL.replace(/^http/, "ws").replace(/\/api\/?$/, "/ws");
  const proto = typeof window !== "undefined" && window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${typeof window !== "undefined" ? window.location.host : "localhost"}/ws`;
})();

export const getToken = () => localStorage.getItem("access_token");

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

type Query = Record<string, string | number | boolean | null | undefined>;

function qs(query?: Query) {
  if (!query) return "";
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
}

async function parse<T>(res: Response): Promise<T> {
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) {
    if (res.status === 401 && getToken()) {
      localStorage.removeItem("access_token");
      localStorage.removeItem("user");
      window.dispatchEvent(new CustomEvent("auth:logout"));
    }
    if (res.status === 403 && data.code === "ONBOARDING_REQUIRED") window.dispatchEvent(new CustomEvent("auth:onboarding"));
    throw new ApiError(res.status, data.error || "Something went wrong", data.code);
  }
  return data as T;
}

export async function api<T = unknown>(
  path: string,
  opts: { method?: string; body?: unknown; query?: Query; signal?: AbortSignal } = {},
): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${API_URL}${path}${qs(opts.query)}`, {
    method: opts.method || (opts.body !== undefined ? "POST" : "GET"),
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    signal: opts.signal,
  });
  return parse<T>(res);
}

/** Absolute URL for API-served media (needed in dev where the API runs on another port). */
export function mediaSrc(url?: string | null) {
  if (!url) return undefined;
  if (url.startsWith("/api/") && API_URL.startsWith("http")) return API_URL.replace(/\/api\/?$/, "") + url;
  if (url.startsWith("/uploads/") && API_URL.startsWith("http")) return API_URL.replace(/\/api\/?$/, "") + url;
  return url;
}

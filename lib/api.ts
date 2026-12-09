/**
 * Shared API Client for CuraLink Web Application
 * Handles authentication headers, CSRF token acquisition/double-submit cookie synchronization,
 * credentials: "include", and standardized error handling.
 */

export function getApiBase(): string {
  // 1. Primary: Explicit Next.js public environment variable (configured on Vercel / .env)
  const envUrl = process.env.NEXT_PUBLIC_API_URL;
  if (typeof envUrl === "string" && envUrl.trim().length > 0) {
    const trimmed = envUrl.trim().replace(/\/+$/, "").replace(/(\/api)+$/i, "");
    return trimmed ? `${trimmed}/api` : "/api";
  }

  // 2. Client-side browser resolution
  if (typeof window !== "undefined") {
    const hostname = window.location.hostname;
    const protocol = window.location.protocol;

    // Any HTTPS deployment or Vercel/CuraLink host must never construct window.location.hostname:5000
    if (
      protocol === "https:" ||
      hostname.endsWith(".vercel.app") ||
      hostname.includes("curalink")
    ) {
      return "https://curalink-backend-api.onrender.com/api";
    }

    // Local HTTP LAN testing only (RFC 1918 private IPv4 ranges on local WiFi)
    const isPrivateLanIp =
      hostname.startsWith("192.168.") ||
      hostname.startsWith("10.") ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(hostname);

    if (protocol === "http:" && isPrivateLanIp) {
      return `http://${hostname}:5000/api`;
    }

    if (hostname === "localhost" || hostname === "127.0.0.1") {
      return "http://localhost:5000/api";
    }
  }

  // 3. Server-side / production build fallback
  if (process.env.NODE_ENV === "production") {
    return "https://curalink-backend-api.onrender.com/api";
  }

  return "http://localhost:5000/api";
}

export function getApiOrigin(): string {
  const apiBase = getApiBase();
  return apiBase.replace(/\/api\/?$/i, "");
}

/**
 * Resolve any backend-relative media URL (/uploads/...) against the live API origin
 * so cross-origin Next.js web/mobile clients never resolve uploads against the Vercel domain.
 */
export function resolveMediaUrl(rawUrl?: string | null): string {
  if (!rawUrl || typeof rawUrl !== "string") return "";
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";
  if (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("data:") ||
    trimmed.startsWith("blob:")
  ) {
    return trimmed;
  }
  const normalizedPath = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return `${getApiOrigin()}${normalizedPath}`;
}

export const API_BASE = getApiBase();

const ACCESS_TOKEN_KEY = "curalink_token";
const REFRESH_TOKEN_KEY = "curalink_refresh_token";

export function getStoredAccessToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(ACCESS_TOKEN_KEY) || sessionStorage.getItem(ACCESS_TOKEN_KEY);
}

export function getStoredRefreshToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(REFRESH_TOKEN_KEY) || sessionStorage.getItem(REFRESH_TOKEN_KEY);
}

export function saveAuthTokens(
  accessToken?: string | null,
  refreshToken?: string | null,
  persistent?: boolean
): void {
  if (typeof window === "undefined") return;
  const useLocal =
    persistent !== undefined ? persistent : Boolean(localStorage.getItem(ACCESS_TOKEN_KEY) || localStorage.getItem(REFRESH_TOKEN_KEY));
  const target = useLocal ? localStorage : sessionStorage;
  const other = useLocal ? sessionStorage : localStorage;

  if (accessToken) {
    target.setItem(ACCESS_TOKEN_KEY, accessToken);
    other.removeItem(ACCESS_TOKEN_KEY);
  }
  if (refreshToken) {
    target.setItem(REFRESH_TOKEN_KEY, refreshToken);
    other.removeItem(REFRESH_TOKEN_KEY);
  }
  invalidateCachedCurrentUser();
}

export function clearAuthTokens(): void {
  if (typeof window !== "undefined") {
    localStorage.removeItem(ACCESS_TOKEN_KEY);
    sessionStorage.removeItem(ACCESS_TOKEN_KEY);
    localStorage.removeItem(REFRESH_TOKEN_KEY);
    sessionStorage.removeItem(REFRESH_TOKEN_KEY);
  }
  invalidateCachedCurrentUser();
}

let cachedMeValue: { user: any; expiresAt: number } | null = null;
let cachedMePromise: Promise<any> | null = null;

export function invalidateCachedCurrentUser(): void {
  cachedMeValue = null;
  cachedMePromise = null;
}

export function primeCachedCurrentUser(user: any): void {
  if (!user || typeof user !== "object") {
    invalidateCachedCurrentUser();
    return;
  }
  cachedMeValue = { user, expiresAt: Date.now() + 20_000 };
  cachedMePromise = null;
}

let lastWarmUpAt = 0;
let warmUpInFlight: Promise<void> | null = null;

/**
 * Wake Render backend + warm TLS/DNS cleanly in background (deduplicated per 30s window).
 */
export function warmUpBackend(): void {
  if (typeof window === "undefined") return;
  const now = Date.now();
  if (warmUpInFlight || now - lastWarmUpAt < 30_000) return;

  lastWarmUpAt = now;
  const healthUrl = `${getApiOrigin()}/health`;
  warmUpInFlight = fetch(healthUrl, {
    method: "GET",
    mode: "cors",
    cache: "no-store",
  })
    .then(() => undefined)
    .catch(() => undefined)
    .finally(() => {
      warmUpInFlight = null;
    });
}

export function getCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(new RegExp(`(^|;\\s*)${name}=([^;]*)`));
  return match ? decodeURIComponent(match[2]) : null;
}

function isSameOriginApi(apiBase: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    return new URL(apiBase, window.location.origin).origin === window.location.origin;
  } catch {
    return false;
  }
}

let cachedCsrfToken: string | null = null;

export async function getCsrfToken(forceFresh = false): Promise<string> {
  const apiBase = getApiBase();
  const sameOrigin = isSameOriginApi(apiBase);

  if (!forceFresh) {
    if (cachedCsrfToken) return cachedCsrfToken;
    // Only trust local document.cookie when frontend and backend share the same origin
    if (sameOrigin) {
      const existingCookie = getCookie("curalink_csrf");
      if (existingCookie) {
        cachedCsrfToken = existingCookie;
        return existingCookie;
      }
    }
  }

  // Fetch fresh token from endpoint with credentials: "include" so browser stores backend cookie
  try {
    const res = await fetch(`${apiBase}/auth/csrf-token`, {
      method: "GET",
      credentials: "include",
    });
    if (res.ok) {
      const data = await res.json();
      if (data.token) {
        cachedCsrfToken = data.token;
        if (sameOrigin && typeof document !== "undefined") {
          try {
            document.cookie = `curalink_csrf=${data.token}; path=/; SameSite=Lax`;
          } catch {}
        }
        return data.token;
      }
    }
  } catch (err) {
    console.warn("Failed to fetch CSRF token:", err);
  }

  return cachedCsrfToken || "";
}

interface RequestOptions extends RequestInit {
  params?: Record<string, string | number | boolean | undefined>;
  _isRetry?: boolean;
  _isAuthRetry?: boolean;
}

export interface ApiResponse<T = any> {
  success: boolean;
  message?: string;
  data?: T;
  [key: string]: any;
}

let refreshInFlight: Promise<string | null> | null = null;

export async function refreshAccessToken(): Promise<string | null> {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      const storedRefresh = getStoredRefreshToken();
      const apiBase = getApiBase();
      const csrfToken = await getCsrfToken().catch(() => "");
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (csrfToken) headers["X-CSRF-Token"] = csrfToken;

      const res = await fetch(`${apiBase}/auth/refresh`, {
        method: "POST",
        headers,
        credentials: "include",
        body: JSON.stringify(storedRefresh ? { refreshToken: storedRefresh } : {}),
      });

      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          clearAuthTokens();
        }
        return null;
      }

      const json = await res.json().catch(() => null);
      const nextToken = json?.data?.token || json?.data?.accessToken || null;
      const nextRefresh = json?.data?.refreshToken || null;
      if (nextToken) {
        saveAuthTokens(nextToken, nextRefresh);
      }
      return nextToken;
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

async function request<T = any>(endpoint: string, options: RequestOptions = {}): Promise<ApiResponse<T>> {
  const normalizedEndpoint = endpoint.replace(/^\/?api(?=\/|$)/i, "");
  const cleanEndpoint = normalizedEndpoint.startsWith("/") ? normalizedEndpoint : `/${normalizedEndpoint}`;
  const apiBase = getApiBase();
  let url = `${apiBase}${cleanEndpoint}`;

  if (options.params) {
    const query = new URLSearchParams();
    Object.entries(options.params).forEach(([k, v]) => {
      if (v !== undefined) query.append(k, String(v));
    });
    const qs = query.toString();
    if (qs) url += `?${qs}`;
  }

  const method = (options.method || "GET").toUpperCase();
  const headers = new Headers(options.headers || {});

  if (!headers.has("Content-Type") && options.body && !(options.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }

  // Attach Bearer token from localStorage/sessionStorage if available
  const token = getStoredAccessToken();
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  // Double-submit CSRF protection for mutating requests
  if (["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
    let csrfToken = headers.get("X-CSRF-Token");
    if (!csrfToken) {
      csrfToken = await getCsrfToken();
      if (csrfToken) {
        headers.set("X-CSRF-Token", csrfToken);
      }
    }
  }

  const response = await fetch(url, {
    ...options,
    method,
    headers,
    credentials: "include", // CRITICAL: Always include credentials for cookies across origins
  });

  let data: any;
  const contentType = response.headers.get("content-type");
  if (contentType && contentType.includes("application/json")) {
    data = await response.json();
  } else {
    data = { success: response.ok, message: await response.text() };
  }

  // Auto-retry once on CSRF mismatch/expiry
  if (response.status === 403 && typeof data?.message === "string" && data.message.toLowerCase().includes("csrf") && !options._isRetry) {
    const freshToken = await getCsrfToken(true);
    if (freshToken) {
      headers.set("X-CSRF-Token", freshToken);
      return request<T>(endpoint, {
        ...options,
        headers,
        _isRetry: true,
      });
    }
  }

  // Auto-refresh expired access token once and retry original request (handles cross-origin 15m JWT expiry cleanly)
  const isAuthEndpoint =
    cleanEndpoint.startsWith("/auth/login") ||
    cleanEndpoint.startsWith("/auth/register") ||
    cleanEndpoint.startsWith("/auth/refresh") ||
    cleanEndpoint.startsWith("/auth/google");
  if (response.status === 401 && !options._isAuthRetry && !isAuthEndpoint) {
    const freshAccess = await refreshAccessToken();
    if (freshAccess) {
      headers.set("Authorization", `Bearer ${freshAccess}`);
    }
    if (freshAccess || getStoredRefreshToken()) {
      return request<T>(endpoint, {
        ...options,
        headers,
        _isAuthRetry: true,
      });
    }
  }

  if (!response.ok) {
    const errorMsg = data?.message || `HTTP ${response.status}: Request failed`;
    const error: any = new Error(errorMsg);
    error.status = response.status;
    error.data = data;
    throw error;
  }

  // Invalidate /auth/me cache whenever user mutates their own profile or avatar
  if (["POST", "PUT", "PATCH", "DELETE"].includes(method) && cleanEndpoint.startsWith("/auth/")) {
    invalidateCachedCurrentUser();
  }

  return data;
}

export async function getCachedCurrentUser(forceRefresh = false): Promise<any> {
  const now = Date.now();
  if (!forceRefresh && cachedMeValue && cachedMeValue.expiresAt > now) {
    return cachedMeValue.user;
  }
  if (!forceRefresh && cachedMePromise) {
    return cachedMePromise;
  }

  cachedMePromise = (async () => {
    try {
      const res = await request<{ user?: any; token?: string }>("/auth/me", { method: "GET" });
      if (res?.data?.token) {
        saveAuthTokens(res.data.token);
      }
      const user = res?.data?.user || null;
      if (user) {
        cachedMeValue = { user, expiresAt: Date.now() + 20_000 };
      }
      return user;
    } finally {
      cachedMePromise = null;
    }
  })();

  return cachedMePromise;
}

export const api = {
  get: <T = any>(endpoint: string, options?: RequestOptions) =>
    request<T>(endpoint, { ...options, method: "GET" }),
  post: <T = any>(endpoint: string, body?: any, options?: RequestOptions) =>
    request<T>(endpoint, {
      ...options,
      method: "POST",
      body: body instanceof FormData ? body : JSON.stringify(body),
    }),
  put: <T = any>(endpoint: string, body?: any, options?: RequestOptions) =>
    request<T>(endpoint, {
      ...options,
      method: "PUT",
      body: body instanceof FormData ? body : JSON.stringify(body),
    }),
  patch: <T = any>(endpoint: string, body?: any, options?: RequestOptions) =>
    request<T>(endpoint, {
      ...options,
      method: "PATCH",
      body: body instanceof FormData ? body : JSON.stringify(body),
    }),
  delete: <T = any>(endpoint: string, options?: RequestOptions) =>
    request<T>(endpoint, { ...options, method: "DELETE" }),
};

export default api;

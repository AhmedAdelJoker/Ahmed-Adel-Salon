import axios, {
  type AxiosError,
  type AxiosInstance,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from "axios";
import { getApiErrorMessage } from "@/lib/core/utils";
import {
  clearTokens,
  getAccessToken,
  getRefreshToken,
  saveTokens,
} from "@/lib/auth/electronTokenStore";

/*
 * The desktop app is the only case where the backend address has to be
 * absolute: the page is loaded from a file on disk (`file:`), so there is no
 * origin to resolve a relative path against, and `file://:8000/...` is a
 * broken URL. Every page served over http(s) -- the dev server, a packaged
 * web build, and the desktop app's own dev mode -- resolves `/api` against
 * its own origin.
 *
 * The protocol decides this, not the user-agent string. Electron's UA also
 * appears in other Electron shells (desktop wrappers, IDE webviews), where the
 * page is served over http and a relative path is both correct and required:
 * an absolute `127.0.0.1` image URL is a *different site* from the page, and
 * the backend's `Cross-Origin-Resource-Policy: same-site` header blocks it
 * (`ERR_BLOCKED_BY_RESPONSE.NotSameSite`), so every avatar silently falls
 * back to initials.
 */
export const isFileOrigin: boolean = window.location.protocol === "file:";
// ملاحظة: على file:// يكون hostname فارغاً، لذلك نثبّت عنوان الباك إند المحلي
// بدل بناء URL معطوب مثل file://:8000/...
const DEFAULT_API_URL: string = isFileOrigin
  ? "http://127.0.0.1:8000/api/v1"
  : "/api/v1";
/**
 * SPDX: سبب الاختيار
 *
 * المتصفح كان يبني `${protocol}//${hostname}:8000/api/v1`، وهذا لا يكون صحيحاً
 * إلا على لابتوب المطوّر. على الإنتاج كان يوجّه كل طلب إلى `https://<host>:8000`
 * وهو منفذ لا يخدمه أحد. سيرفر التطوير يوكّل `/api` إلى الباك-إند المحلي،
 * والـ WebSocket نفسه (`SocketContext.buildSocketUrl`) يستخدم منفذ الصفحة
 * أصلاً — فالمسار النسبي هو ما يجعل الاثنين على أصل واحد بدل أن يطلب HTTP
 * تصريح CORS بينما WS لا يطلبه. نشر على أصل منفصل يضبط `VITE_API_URL`.
 */
export const baseURL: string = import.meta.env.VITE_API_URL || DEFAULT_API_URL;
export const staticURL: string = baseURL.replace("/api/v1", "");

/**
 * How the session travels for the current page.
 *
 * - `web`  (http/https): the backend owns the session in httpOnly cookies
 *   (`salonpro_access`, `salonpro_refresh`) and the SPA only echoes the
 *   JS-readable `salonpro_csrf` cookie in `X-CSRF-Token`. No token is ever
 *   written to localStorage, and no `Authorization` header is sent.
 * - `file` (Electron on `file://`): cookies do not survive the opaque file
 *   origin, so the shell authenticates with Bearer tokens. They live in the
 *   main process encrypted by `safeStorage` (see `electronTokenStore`), with
 *   localStorage only as a legacy fallback.
 */
export type AuthMode = "web" | "file";

export function authModeFor(protocol: string): AuthMode {
  return protocol === "file:" ? "file" : "web";
}

export const currentAuthMode: AuthMode = isFileOrigin ? "file" : "web";

export const CSRF_COOKIE_NAME = "salonpro_csrf";
export const CSRF_HEADER_NAME = "X-CSRF-Token";

const UNSAFE_METHODS = new Set(["post", "put", "patch", "delete"]);

/** True for the methods a CSRF token has to protect (anything but reads). */
export function isUnsafeHttpMethod(method: string | undefined): boolean {
  return UNSAFE_METHODS.has((method ?? "get").toLowerCase());
}

/**
 * Reads one cookie by name from a cookie string (`document.cookie` by
 * default). The cookie jar is the browser's, so this only ever sees
 * non-httpOnly cookies -- which is exactly why `salonpro_csrf` is the one
 * readable session cookie.
 */
export function readCookieValue(
  name: string,
  cookieSource?: string,
): string | null {
  const source =
    cookieSource ?? (typeof document !== "undefined" ? document.cookie : "");
  if (!source) return null;
  for (const part of source.split(";")) {
    const separator = part.indexOf("=");
    if (separator === -1) continue;
    if (part.slice(0, separator).trim() !== name) continue;
    const rawValue = part.slice(separator + 1).trim();
    try {
      return decodeURIComponent(rawValue);
    } catch {
      return rawValue;
    }
  }
  return null;
}

/**
 * The auth-related headers for one request.
 *
 * Web mode adds the CSRF echo on state-changing calls; it deliberately never
 * adds `Authorization`, because the httpOnly cookie is the credential.
 * `file://` mode adds nothing here: the request interceptor injects the
 * Bearer header from the token store.
 */
export function csrfHeadersFor(
  mode: AuthMode,
  method: string | undefined,
  cookieSource?: string,
): Record<string, string> {
  if (mode !== "web" || !isUnsafeHttpMethod(method)) return {};
  const csrf = readCookieValue(CSRF_COOKIE_NAME, cookieSource);
  return csrf ? { [CSRF_HEADER_NAME]: csrf } : {};
}

/**
 * Auth transport endpoints must never trigger the 401 refresh-and-retry.
 *
 * `/auth/login` is the important one: a wrong password or a missing TOTP code
 * answers 401 with `X-2FA-Required`, and running that through the refresh
 * interceptor would replace the original error (and its header) with the
 * refresh call's own failure -- the login form would lose the signal that
 * opens the one-time-code field. `/auth/logout` and `/auth/refresh` are
 * excluded to avoid refreshing a session while it is being ended or
 * re-minted.
 */
export function isAuthTransportPath(url: string | undefined): boolean {
  if (!url) return false;
  const path = url.split("?")[0];
  return (
    path.endsWith("/auth/login") ||
    path.endsWith("/auth/logout") ||
    path.endsWith("/auth/refresh")
  );
}

export const api: AxiosInstance = axios.create({
  baseURL,
  // Web mode rides on cookies; the backend answers with
  // Access-Control-Allow-Credentials, so cross-origin deployments work too.
  // file:// keeps it off: the Electron shell authenticates with a Bearer header,
  // and flipping a credentialled request on would change how its opaque origin
  // is treated by CORS for no benefit.
  withCredentials: !isFileOrigin,
  headers: {
    "Content-Type": "application/json",
  },
});

let isRefreshing = false;

interface QueuedRequest {
  resolve: (_token: string | null) => void;
  reject: (_error: unknown) => void;
}

let failedQueue: QueuedRequest[] = [];

const processQueue = (error: unknown, token: string | null = null): void => {
  failedQueue.forEach((promise) => {
    if (error) {
      promise.reject(error);
    } else {
      promise.resolve(token);
    }
  });
  failedQueue = [];
};

interface RetryableRequestConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
}

export function setAuthToken(token: string | null | undefined): void {
  if (!isFileOrigin) {
    // Web mode: the backend set httpOnly cookies on the response. Nothing to
    // persist here -- and a stale Authorization default from a previous build
    // must not leak into the cookie session.
    delete api.defaults.headers.common.Authorization;
    return;
  }
  if (token) {
    saveTokens({ accessToken: token, refreshToken: getRefreshToken() });
    api.defaults.headers.common.Authorization = `Bearer ${token}`;
  } else {
    clearTokens();
    delete api.defaults.headers.common.Authorization;
  }
}

api.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    config.headers =
      config.headers ?? ({} as InternalAxiosRequestConfig["headers"]);
    if (isFileOrigin) {
      // Desktop on file://: Bearer transport backed by the token store.
      const token = getAccessToken();
      if (token) {
        config.headers.Authorization = `Bearer ${token}`;
      }
      return config;
    }
    // Web: the session cookie rides along automatically; the CSRF echo is the
    // only auth header JavaScript is allowed (and required) to add.
    const csrfHeaders = csrfHeadersFor("web", config.method);
    for (const [name, value] of Object.entries(csrfHeaders)) {
      config.headers[name] = value;
    }
    return config;
  },
  (error: unknown) => Promise.reject(error),
);

api.interceptors.response.use(
  (response: AxiosResponse) => response,
  async (error: AxiosError) => {
    // Robustly handle error messages to prevent React rendering objects
    const message = getApiErrorMessage(error);
    error.message = message;

    // Sanitize the response data detail if it exists, so legacy toast.error(error.response.data.detail) calls don't crash React
    const responseData = error.response?.data as
      | { detail?: unknown }
      | undefined;
    if (responseData) {
      const rawDetail = responseData.detail;
      // Structured errors carry a stable code beside the human message.
      // Preserve it on the error object before the detail is flattened to
      // display text, so callers can branch on the code, not on copy.
      if (rawDetail && typeof rawDetail === "object" && !Array.isArray(rawDetail)) {
        const code = (rawDetail as { code?: unknown }).code;
        if (typeof code === "string" && code) {
          (error as AxiosError & { code?: string }).code = code;
        }
      }
      if (
        typeof responseData.detail === "object" ||
        Array.isArray(responseData.detail)
      ) {
        responseData.detail = message;
      }
    }

    const originalRequest = error.config as RetryableRequestConfig | undefined;

    if (!originalRequest) {
      return Promise.reject(error);
    }

    const status = error.response?.status;

    if (status !== 401 || originalRequest._retry) {
      return Promise.reject(error);
    }

    if (!isFileOrigin) {
      // ── Web mode: renew the httpOnly cookie session, never a token ──────
      if (isAuthTransportPath(originalRequest.url)) {
        return Promise.reject(error);
      }

      // Marked before the single-flight check so a queued retry that 401s
      // again rejects instead of starting a second refresh round.
      originalRequest._retry = true;

      if (isRefreshing) {
        return new Promise<string | null>((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        })
          .then(() => api(originalRequest))
          .catch((queueError: unknown) => Promise.reject(queueError));
      }

      isRefreshing = true;

      try {
        // The refresh cookie is httpOnly and path-scoped to /auth, so the
        // request carries it automatically; the CSRF echo is still required
        // because this is a mutating call made with session cookies present.
        await axios.post(
          `${baseURL}/auth/refresh`,
          {},
          {
            withCredentials: true,
            headers: csrfHeadersFor("web", "post"),
          },
        );

        processQueue(null, null);
        return api(originalRequest);
      } catch (refreshError: unknown) {
        processQueue(refreshError, null);
        // Only an explicit auth rejection ends the session. A network error
        // or a 5xx from a restarting backend is transient: treating it as a
        // logout would drop every connected till mid-shift.
        const refreshStatus = (
          refreshError as AxiosError | undefined
        )?.response?.status;
        if (refreshStatus === 401 || refreshStatus === 403) {
          // The cookie session is gone. `user` is the only auth artifact the
          // web client still stores -- clearing it is the whole local logout.
          localStorage.removeItem("user");
          if (window.location.pathname !== "/login") {
            window.location.href = "/login";
          }
        }
        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }

    // ── file:// mode: Bearer-token refresh from the token store ───────────
    const refreshToken = getRefreshToken();

    if (refreshToken) {
      if (isRefreshing) {
        return new Promise<string | null>((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        })
          .then((token) => {
            originalRequest.headers = originalRequest.headers ?? ({} as RetryableRequestConfig["headers"]);
            originalRequest.headers.Authorization = `Bearer ${token}`;
            return api(originalRequest);
          })
          .catch((queueError: unknown) => Promise.reject(queueError));
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const response = await axios.post<{ access_token?: string; refresh_token?: string }>(
          `${baseURL}/auth/refresh`,
          {
            refresh_token: refreshToken,
          },
        );

        const newToken = response.data?.access_token;
        const newRefreshToken = response.data?.refresh_token;

        if (!newToken) {
          throw new Error("Refresh response does not contain access_token");
        }

        saveTokens({
          accessToken: newToken,
          refreshToken: newRefreshToken ?? refreshToken,
        });

        processQueue(null, newToken);
        originalRequest.headers = originalRequest.headers ?? ({} as RetryableRequestConfig["headers"]);
        originalRequest.headers.Authorization = `Bearer ${newToken}`;
        return api(originalRequest);
      } catch (refreshError: unknown) {
        processQueue(refreshError, null);
        // Only an explicit auth rejection ends the session. A network error
        // or a 5xx from a restarting backend is transient: clearing the
        // tokens here turned every backend hiccup into a forced logout on
        // every connected till, mid-shift.
        const refreshStatus = (
          refreshError as AxiosError | undefined
        )?.response?.status;
        const sessionRejected =
          refreshStatus === 401 || refreshStatus === 403;
        if (sessionRejected) {
          clearTokens();
          localStorage.removeItem("user");

          if (window.location.pathname !== "/login") {
            window.location.href = "/login";
          }
        }

        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  },
);

export default api;

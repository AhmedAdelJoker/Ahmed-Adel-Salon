import axios, {
  type AxiosError,
  type AxiosInstance,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from "axios";
import { getApiErrorMessage } from "@/lib/core/utils";

declare global {
  interface Window {
    electronAPI?: unknown;
  }
}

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
const isFileOrigin: boolean = window.location.protocol === "file:";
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

export const api: AxiosInstance = axios.create({
  baseURL,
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
  if (token) {
    localStorage.setItem("token", token);
    api.defaults.headers.common.Authorization = `Bearer ${token}`;
  } else {
    localStorage.removeItem("token");
    delete api.defaults.headers.common.Authorization;
  }
}

api.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    const token = localStorage.getItem("token");
    if (token) {
      config.headers = config.headers ?? ({} as InternalAxiosRequestConfig["headers"]);
      config.headers.Authorization = `Bearer ${token}`;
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
    const refreshToken = localStorage.getItem("refresh_token");

    if (status === 401 && refreshToken && !originalRequest._retry) {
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

        setAuthToken(newToken);
        if (newRefreshToken) {
          localStorage.setItem("refresh_token", newRefreshToken);
        }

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
          localStorage.removeItem("token");
          localStorage.removeItem("refresh_token");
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

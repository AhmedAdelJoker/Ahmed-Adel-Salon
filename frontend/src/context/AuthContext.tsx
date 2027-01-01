import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import api, { isFileOrigin } from "@/services/api";
import {
  clearTokens,
  getAccessToken,
  getRefreshToken,
  loadElectronTokens,
  saveTokens,
} from "@/lib/auth/electronTokenStore";
import { needsTwoFactorEnrollment } from "@/lib/auth/twoFactorEnrollment";
import { toast } from "react-hot-toast";
import type { ID } from "@/types/common";

export interface AuthUser {
  id?: ID;
  user_id?: ID;
  employee_id?: ID;
  barber_id?: ID;
  phone?: string;
  avatar_url?: string;
  commission_rate?: number | string;
  username?: string;
  email?: string;
  full_name?: string;
  fullName?: string;
  role?: string;
  is_active?: boolean;
  /** Per-user page-access overrides from GET /auth/me; absent = role defaults. */
  permissions?: Record<string, boolean> | null;
  [key: string]: unknown;
}

export interface LogoutOptions {
  silent?: boolean;
  redirect?: boolean;
}

export interface AuthContextValue {
  user: AuthUser | null;
  currentUser: AuthUser | null;
  isAuthenticated: boolean;
  loading: boolean;
  login: (username: string, password: string, totpCode?: string) => Promise<AuthUser>;
  logout: (options?: LogoutOptions) => void;
  refreshUser: () => Promise<AuthUser | null>;
  fetchUserProfile: () => Promise<AuthUser | null>;
}

interface AxiosLikeError {
  response?: {
    status?: number;
    headers?: Record<string, string | undefined>;
    data?: {
      detail?: unknown;
    };
  };
}

export class TotpRequiredError extends Error {
  code = "TOTP_REQUIRED" as const;
  constructor() {
    super("TOTP_REQUIRED");
    this.name = "TotpRequiredError";
  }
}

const AuthContext = createContext<AuthContextValue | null>(null);

const readStoredUser = (): AuthUser | null => {
  try {
    const raw = localStorage.getItem("user");
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  } catch (err) {
    return null;
  }
};

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<AuthUser | null>(() => readStoredUser());
  const [loading, setLoading] = useState<boolean>(() => {
    // Both modes must verify before rendering protected UI. In file:// mode the
    // session may live in the main process's encrypted store, which is only
    // readable asynchronously -- loading starts true and the mount effect ends
    // it after loadElectronTokens() settles.
    return true;
  });

  const logout = useCallback(({ silent = false, redirect = true }: LogoutOptions = {}) => {
    // Phase 3: revoke server-side tokens (best-effort) so a stolen token
    // cannot be reused after logout. Local cleanup always runs.
    let cookieLogout: Promise<unknown> | null = null;
    try {
      if (isFileOrigin) {
        const token = getAccessToken();
        const refreshToken = getRefreshToken();
        if (token) {
          void api
            .post(
              "/auth/logout",
              { refresh_token: refreshToken ?? undefined },
              { headers: { Authorization: `Bearer ${token}` } },
            )
            .catch(() => undefined);
        }
      } else {
        // Web mode: the httpOnly cookies are the session, so the server has to
        // clear them -- always, regardless of what the UI remembers locally.
        // Kept as a promise because the redirect below waits for it: a page
        // unload aborts the request, and the still-valid cookie would sign the
        // user straight back in on the next /auth/me probe.
        cookieLogout = api
          .post("/auth/logout", undefined, { timeout: 4000 })
          .catch(() => undefined);
      }
    } catch {
      /* storage/network unavailable — still clear local state below */
    }
    if (isFileOrigin) {
      clearTokens();
    }
    localStorage.removeItem("user");
    setUser(null);

    if (!silent) {
      toast.success("تم تسجيل الخروج بنجاح");
    }

    if (!redirect) return;
    const goToLogin = () => {
      if (window.location.pathname !== "/login") {
        window.location.href = "/login";
      }
    };
    if (cookieLogout) {
      void cookieLogout.finally(goToLogin);
    } else {
      goToLogin();
    }
  }, []);

  const fetchUserProfile = useCallback(async (): Promise<AuthUser | null> => {
    if (isFileOrigin) {
      const token = getAccessToken();
      if (!token) {
        setUser(null);
        return null;
      }
    }

    try {
      const response = await api.get("/auth/me");
      const profile = (response.data || null) as AuthUser | null;
      setUser(profile);

      if (profile) {
        localStorage.setItem("user", JSON.stringify(profile));
      }

      return profile;
    } catch (err) {
      // An enrolment-only session is refused by /auth/me exactly like an expired
      // token is -- both answer 403 -- but they are opposites: this session is
      // valid, it just may not read the profile yet. Logging out here cleared
      // the very flag RequireAuth redirects on, so the user was bounced to
      // /login with no route to the panel that would unblock them, and every
      // reload repeated it. Trust the stored user and let the guard route; the
      // enrolment tab is the only page reachable in this state.
      if (needsTwoFactorEnrollment()) {
        const stored = readStoredUser();
        if (stored) {
          setUser(stored);
          return stored;
        }
      }
      const status = (err as AxiosLikeError)?.response?.status;
      if (!isFileOrigin && status !== 401 && status !== 403) {
        // Network hiccup or a 5xx from a restarting backend: the cookie session
        // is still whatever it was. Dropping it here would log every connected
        // till out mid-shift for a transient failure.
        console.error("Failed to fetch user profile", err);
        const stored = readStoredUser();
        setUser(stored);
        return stored;
      }
      console.error("Failed to fetch user profile", err);
      if (isFileOrigin) {
        logout({ silent: true });
      } else {
        // The cookie session was rejected (the response interceptor already
        // cleared it after a failed refresh). Keep the local state in step.
        localStorage.removeItem("user");
        setUser(null);
        if (window.location.pathname !== "/login") {
          window.location.href = "/login";
        }
      }
      return null;
    }
  }, [logout, needsTwoFactorEnrollment]);

  useEffect(() => {
    const handleStorageChange = (event: StorageEvent) => {
      // `user` is the only auth artifact in localStorage in either mode: web
      // keeps the session in httpOnly cookies, file:// keeps the tokens in the
      // encrypted store. Another tab removing it means its logout already
      // ended the shared session, so this tab must drop it too.
      if (event.key !== "user") return;
      if (!event.newValue) {
        setUser(null);
        if (window.location.pathname !== "/login") {
          window.location.href = "/login";
        }
      } else {
        void fetchUserProfile();
      }
    };

    window.addEventListener("storage", handleStorageChange);
    return () => window.removeEventListener("storage", handleStorageChange);
  }, [fetchUserProfile]);

  useEffect(() => {
    if (!isFileOrigin) {
      // Web mode: verify the cookie session on every mount, even with no
      // stored user -- a fresh browser may still hold a valid session cookie,
      // and a stale stored user must not outrank the server's answer.
      fetchUserProfile().finally(() => setLoading(false));
      return;
    }

    // file://: the session may be in the main process's encrypted store, so the
    // token check has to wait for the async load before deciding anything.
    // Loading stays true for that whole window to avoid a signed-out flash.
    let cancelled = false;
    const boot = async () => {
      await loadElectronTokens();
      if (cancelled) return;
      const token = getAccessToken();
      if (!token) {
        setUser(null);
        setLoading(false);
        return;
      }
      // The restricted session cannot read /auth/me, so the refresh at mount is
      // a guaranteed 403 that used to trigger logout and bounce the user to
      // /login. The stored user is authoritative enough to render the enrolment
      // tab, and the real refresh happens after they enroll.
      if (needsTwoFactorEnrollment()) {
        const stored = readStoredUser();
        if (stored) {
          setUser(stored);
          setLoading(false);
          return;
        }
      }
      await fetchUserProfile();
      if (!cancelled) setLoading(false);
    };
    void boot();
    return () => {
      cancelled = true;
    };
  }, [fetchUserProfile, needsTwoFactorEnrollment]);

  const login = useCallback(
    async (username: string, password: string, totpCode?: string): Promise<AuthUser> => {
      try {
        const formData = new URLSearchParams();
        formData.append("username", username);
        formData.append("password", password);
        if (totpCode) {
          formData.append("totp_code", totpCode);
        }

        const response = await api.post("/auth/login", formData, {
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
          },
        });

        const {
          access_token,
          refresh_token,
          user: userData,
          "2fa_enrollment_required": enrollmentRequired,
          "2fa_enrollment_due": enrollmentDue,
        } = response.data as {
          access_token: string;
          refresh_token?: string;
          user: AuthUser;
          "2fa_enrollment_required"?: boolean;
          "2fa_enrollment_due"?: string | null;
        };
        // Web mode: the backend set httpOnly session cookies on this very
        // response -- writing the tokens to localStorage would undo the whole
        // point of the cookie transport. file:// keeps the legacy storage.
        if (isFileOrigin) {
          saveTokens({
            accessToken: access_token,
            refreshToken: refresh_token ?? getRefreshToken(),
          });
        }

        // Mandatory 2FA.
        //
        // A restricted session is still stored, deliberately: the two enrolment
        // endpoints are the only ones it can reach, so throwing the token away
        // would leave the user unable to complete the setup that unlocks it.
        // Every other route answers 403 for this token, which
        // `ProtectedRoute` turns back into a redirect here.
        //
        // The softer case is a normal session with a deadline. It is recorded so
        // the UI can prompt, and deliberately not surfaced as an error: a working
        // login should not look like a failed one.
        if (enrollmentRequired) {
          localStorage.setItem("2fa_enrollment_required", "true");
        } else {
          localStorage.removeItem("2fa_enrollment_required");
        }

        if (enrollmentDue) {
          localStorage.setItem("2fa_enrollment_due", enrollmentDue);
        } else {
          localStorage.removeItem("2fa_enrollment_due");
        }

        localStorage.setItem("user", JSON.stringify(userData));
        setUser(userData);

        if (enrollmentRequired) {
          // `toast()` rather than `toast.warning`: react-hot-toast has no
          // `warning` method, and calling one that does not exist is a TypeError
          // on the login path -- exactly the moment this must not fail.
          toast("يجب تفعيل التحقق بخطوتين قبل متابعة استخدام النظام");
          return userData;
        }

        toast.success(
          `مرحباً بك مجدداً، ${
            userData?.full_name ||
            userData?.fullName ||
            userData?.username ||
            "مستخدم"
          }`,
        );

        return userData;
      } catch (err) {
        console.error("Login error details:", (err as AxiosLikeError).response?.data);
        // 2FA gate: surface a typed error (no generic toast) so the
        // login form can reveal the one-time-code field instead.
        const resp = (err as AxiosLikeError).response;
        if (resp?.status === 401 && resp?.headers?.["x-2fa-required"] === "totp") {
          throw new TotpRequiredError();
        }
        let errorMsg = "فشل تسجيل الدخول";
        const detail = (err as AxiosLikeError).response?.data?.detail;

        if (typeof detail === "string") {
          errorMsg = detail;
        } else if (Array.isArray(detail)) {
          const firstError = detail[0] as string | { msg?: string } | undefined;
          errorMsg =
            typeof firstError === "string"
              ? firstError
              : firstError?.msg || JSON.stringify(firstError);
        } else if (detail && typeof detail === "object") {
          errorMsg =
            (detail as { msg?: string }).msg || JSON.stringify(detail);
        }

        toast.error(errorMsg);
        throw err;
      }
    },
    [],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      currentUser: user,
      isAuthenticated: isFileOrigin
        ? Boolean(user && getAccessToken())
        : Boolean(user),
      loading,
      login,
      logout,
      refreshUser: fetchUserProfile,
      fetchUserProfile,
    }),
    [user, loading, login, logout, fetchUserProfile],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = (): AuthContextValue => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return context;
};

import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  CSRF_COOKIE_NAME,
  CSRF_HEADER_NAME,
  api,
  authModeFor,
  csrfHeadersFor,
  isAuthTransportPath,
  isUnsafeHttpMethod,
  readCookieValue,
  setAuthToken,
} from "@/services/api";

/**
 * The cookie transport is mostly browser behaviour (httpOnly cookies, the
 * cookie jar, the WS handshake) and cannot be exercised in jsdom. What *can*
 * be pinned is the pure decision layer: which mode an origin maps to, which
 * methods need a CSRF echo, how the CSRF cookie is read, and that web mode
 * never writes a token to storage.
 */

describe("authModeFor", () => {
  it("keeps the legacy Bearer transport for file:// only", () => {
    expect(authModeFor("file:")).toBe("file");
  });

  it("uses the cookie transport for http and https", () => {
    expect(authModeFor("http:")).toBe("web");
    expect(authModeFor("https:")).toBe("web");
  });
});

describe("isUnsafeHttpMethod", () => {
  it("flags every mutating method", () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE", "post"]) {
      expect(isUnsafeHttpMethod(method)).toBe(true);
    }
  });

  it("treats reads (and a missing method) as safe", () => {
    for (const method of ["GET", "HEAD", "OPTIONS", "get", undefined]) {
      expect(isUnsafeHttpMethod(method)).toBe(false);
    }
  });
});

describe("readCookieValue", () => {
  it("finds a cookie among many", () => {
    const jar = "theme=dark; salonpro_csrf=abc123; language=ar";
    expect(readCookieValue(CSRF_COOKIE_NAME, jar)).toBe("abc123");
  });

  it("decodes the value the browser stored encoded", () => {
    expect(readCookieValue("salonpro_csrf", "salonpro_csrf=a%2Bb%3D")).toBe("a+b=");
  });

  it("returns null when the cookie is absent or the source is empty", () => {
    expect(readCookieValue(CSRF_COOKIE_NAME, "theme=dark")).toBeNull();
    expect(readCookieValue(CSRF_COOKIE_NAME, "")).toBeNull();
  });

  it("does not match a cookie whose name is only a prefix", () => {
    expect(readCookieValue("salonpro_csrf", "salonpro_csrf_old=zzz")).toBeNull();
  });

  it("keeps a raw value that is not valid percent-encoding", () => {
    expect(readCookieValue("salonpro_csrf", "salonpro_csrf=100%")).toBe("100%");
  });

  it("reads document.cookie by default", () => {
    document.cookie = "salonpro_csrf=from-document";
    expect(readCookieValue(CSRF_COOKIE_NAME)).toBe("from-document");
  });
});

describe("csrfHeadersFor", () => {
  const jar = "salonpro_csrf=nonce-1";

  it("echoes the CSRF cookie on web writes", () => {
    expect(csrfHeadersFor("web", "post", jar)).toEqual({
      [CSRF_HEADER_NAME]: "nonce-1",
    });
    expect(csrfHeadersFor("web", "DELETE", jar)).toEqual({
      [CSRF_HEADER_NAME]: "nonce-1",
    });
  });

  it("adds nothing to web reads", () => {
    expect(csrfHeadersFor("web", "get", jar)).toEqual({});
  });

  it("adds nothing when the CSRF cookie is missing", () => {
    expect(csrfHeadersFor("web", "post", "theme=dark")).toEqual({});
  });

  it("adds nothing on file://, where the Bearer header is the credential", () => {
    expect(csrfHeadersFor("file", "post", jar)).toEqual({});
  });
});

describe("isAuthTransportPath", () => {
  it("exempts login, logout and refresh from the 401 refresh loop", () => {
    expect(isAuthTransportPath("/auth/login")).toBe(true);
    expect(isAuthTransportPath("/api/v1/auth/logout")).toBe(true);
    expect(isAuthTransportPath("http://x/api/v1/auth/refresh?x=1")).toBe(true);
  });

  it("lets other endpoints (including /auth/me) attempt the refresh", () => {
    expect(isAuthTransportPath("/auth/me")).toBe(false);
    expect(isAuthTransportPath("/appointments")).toBe(false);
    expect(isAuthTransportPath(undefined)).toBe(false);
  });
});

describe("setAuthToken in web mode", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete api.defaults.headers.common.Authorization;
  });

  it("never writes a token to localStorage", () => {
    setAuthToken("access-token-from-a-login-body");
    expect(localStorage.setItem).not.toHaveBeenCalledWith(
      "token",
      expect.anything(),
    );
  });

  it("drops a stale Authorization default", () => {
    api.defaults.headers.common.Authorization = "Bearer stale";
    setAuthToken("fresh");
    expect(api.defaults.headers.common.Authorization).toBeUndefined();
  });
});

describe("api instance", () => {
  it("sends credentials so the session cookies ride along", () => {
    expect(api.defaults.withCredentials).toBe(true);
  });
});

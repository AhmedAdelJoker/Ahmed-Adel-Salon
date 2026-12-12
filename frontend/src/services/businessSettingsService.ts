import { api } from "@/services/api";
import { normalizeItemResponse } from "@/services/apiAdapter";

/**
 * Shared cache for GET /business-settings.
 *
 * The settings shell and four panels (shop/hours/loyalty/website) all read
 * the same row. Without a cache, one walk through the tabs fired the GET
 * 3–5 times (measured live). This module-level cache dedupes concurrent
 * reads, serves fresh reads for 60s, and is re-seeded from every successful
 * write response (PUT/logo/publish all return the full row) so panels never
 * show a stale copy after a save in another tab. The settings shell seeds
 * it too via `setCachedBusinessSettings` after its own direct GET/PUTs.
 *
 * This is deliberately below React Query rather than replacing it: the shell
 * owns a hand-rolled draft/conflict state machine that a query migration
 * would have to rewrite wholesale. The cache gives the same dedupe and
 * freshness guarantees for reads; writers already round-trip the server.
 */
export const BUSINESS_SETTINGS_CACHE_TTL_MS = 60_000;

let cached: { data: unknown; at: number } | null = null;
let inFlight: Promise<unknown> | null = null;

function clone<T>(value: T): T {
  if (value === null || value === undefined) return value;
  try {
    return structuredClone(value);
  } catch {
    try {
      return JSON.parse(JSON.stringify(value)) as T;
    } catch {
      return value;
    }
  }
}

export function getCachedBusinessSettings(): unknown | null {
  if (cached && Date.now() - cached.at < BUSINESS_SETTINGS_CACHE_TTL_MS) {
    return clone(cached.data);
  }
  return null;
}

export function setCachedBusinessSettings(data: unknown): void {
  if (data !== null && data !== undefined) {
    cached = { data: clone(data), at: Date.now() };
  }
}

export function invalidateBusinessSettingsCache(): void {
  cached = null;
}

async function patchDomain(path: string, payload: unknown) {
  const response = await api.patch(path, payload);
  const data = normalizeItemResponse(response);
  setCachedBusinessSettings(data);
  return data;
}

export const businessSettingsService = {
  get: async () => {
    const hit = getCachedBusinessSettings();
    if (hit !== null) return hit;
    if (inFlight) return clone(await inFlight);
    inFlight = (async () => {
      const response = await api.get("/business-settings");
      return normalizeItemResponse(response);
    })();
    try {
      const data = await inFlight;
      setCachedBusinessSettings(data);
      return clone(data);
    } finally {
      inFlight = null;
    }
  },

  update: async (payload) => {
    const response = await api.put("/business-settings", payload);
    const data = normalizeItemResponse(response);
    setCachedBusinessSettings(data);
    return data;
  },

  // Domain-scoped writes (PATCH). Each settings section owns its endpoint so
  // contracts stay small; the shared write path on the server keeps the same
  // optimistic-locking, revision and audit behavior as the legacy PUT above.
  updateShop: async (payload) => patchDomain("/business-settings/shop", payload),
  updateWorkingHours: async (payload) =>
    patchDomain("/business-settings/working-hours", payload),
  updateLanding: async (payload) =>
    patchDomain("/business-settings/landing", payload),
  updateLoyalty: async (payload) =>
    patchDomain("/business-settings/loyalty", payload),
  updateFinancial: async (payload) =>
    patchDomain("/business-settings/financial", payload),

  uploadLogo: async (formData) => {
    const response = await api.post("/business-settings/logo", formData, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    const data = normalizeItemResponse(response);
    setCachedBusinessSettings(data);
    return data;
  },

  previewLoyalty: async (params: {
    points_per_egp?: number;
    redemption_rate?: number;
    points_expiry_months?: number;
  }) => {
    const response = await api.get("/business-settings/loyalty/preview", { params });
    return normalizeItemResponse(response);
  },

  publishSite: async () => {
    const response = await api.post("/business-settings/publish-site");
    const data = normalizeItemResponse(response);
    setCachedBusinessSettings(data);
    return data;
  },

  getWhatsAppStatus: async () => {
    const response = await api.get("/integrations/whatsapp/status");
    return normalizeItemResponse(response);
  },

  sendWhatsAppTest: async (payload) => {
    const response = await api.post("/integrations/whatsapp/test", payload);
    return normalizeItemResponse(response);
  },
};

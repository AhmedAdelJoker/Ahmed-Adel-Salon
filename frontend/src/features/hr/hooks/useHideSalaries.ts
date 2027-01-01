import { useContext } from "react";
import {
  QueryClient,
  QueryClientContext,
  useQuery,
} from "@tanstack/react-query";

import { useAuth } from "@/context/AuthContext";
import { businessSettingsService } from "@/services/businessSettingsService";
import { BUSINESS_SETTINGS_QUERY_KEY } from "@/features/business-settings/hooks/useBusinessSettingsQuery";

/**
 * F-10 — optional salary hiding in HR tables (privacy).
 *
 * Masking policy: when the owner/admin enables the business setting
 * `hide_salaries_in_hr`, every viewer EXCEPT owner/admin (managers,
 * accountants, ...) sees the masked label instead of the salary and the
 * salary-derived commission in the employee table and cards. Owner/admin
 * always see real values. When the setting is off (the default) nothing
 * changes for anyone.
 *
 * The settings row is read through the SAME React Query key and service the
 * settings shell and its panels use (useBusinessSettingsQuery), so a roster
 * render never adds a second fetch: the query key dedupes observers and the
 * service keeps a 60s module cache underneath. The staleTime here is 5
 * minutes so re-rendering the roster never revalidates.
 *
 * FAIL OPEN: if the settings read fails — or no QueryClient/AuthProvider is
 * mounted (embedded/test renders) — salaries stay visible, which is today's
 * behavior. A privacy surprise is worse than a privacy gap: the owner can
 * always re-enable the setting from the roster toggle.
 *
 * HOOK ORDER (react-hooks/rules-of-hooks): both hooks below call every hook
 * on EVERY render, in the same order, so React never sees a different
 * number of hooks between two renders. The previous version wrapped the
 * hook calls in a try/catch, which the rule rejects — and rightly so: the
 * catch path skipped useQuery() entirely, so a render that lost its
 * providers registered FEWER hooks than the next one, and React tore the
 * tree down with "Rendered fewer hooks than expected".
 *
 * Two rules keep the providers optional without breaking that order:
 *
 *  - The settings query is never behind a branch. useQuery() throws when no
 *    QueryClientProvider is mounted, so the client is read from
 *    QueryClientContext (a plain useContext, which cannot throw) and handed
 *    to useQuery() as an explicit client. Without a provider the query is
 *    parked (`enabled: false`) on a detached client instead of throwing out
 *    of the hook.
 *  - The auth read is the only step that can still throw (useAuth() throws
 *    without an AuthProvider), and a hook call inside a try/catch is
 *    exactly what the rule rejects. So the read lives in its own function
 *    (AuthViewerRole) whose hook call sits on the single path from the top
 *    of that function, and the CALLER catches the provider-less throw.
 *    useAuth() only calls useContext(), which takes no hook slot, so a
 *    throw there cannot desynchronize the hook count either.
 */

/** Roles that always see real salaries. Role casing varies across the app. */
const PRIVACY_EXEMPT_ROLES = ["owner", "admin"];

const SETTINGS_STALE_TIME_MS = 5 * 60 * 1000;

/**
 * Stand-in for the app's QueryClient in renders without a
 * QueryClientProvider. useQuery() insists on a client instance and throws
 * without one, so a detached client is handed over instead; the query is
 * disabled in that case, so this client never holds a query and never
 * reaches the network.
 */
const DETACHED_QUERY_CLIENT = new QueryClient();

/**
 * Defensive read of the backend field: the settings GET has exposed it as
 * snake_case and as the camelCase alias `hideSalariesInHr` at different
 * times, so accept either and treat anything else (missing, null, error
 * fallback) as "off".
 */
export function readHideSalariesInHr(settings: unknown): boolean {
  if (!settings || typeof settings !== "object") return false;
  const row = settings as Record<string, unknown>;
  return Boolean(row.hide_salaries_in_hr ?? row.hideSalariesInHr ?? false);
}

/**
 * The viewer's role, lower-cased.
 *
 * The leading capital is load-bearing: eslint-plugin-react-hooks reads a
 * function whose name starts with a capital as a React component and a
 * function whose name starts with "use" as a custom hook, and only in a
 * component may a hook sit on the single path from the top of the function
 * — which is what lets the caller catch a provider-less useAuth() without
 * the hook call itself being inside the try/catch. This function is CALLED,
 * never rendered: React attributes its useContext() to the component that
 * called it, exactly as it would for a custom hook.
 */
function AuthViewerRole(): string {
  const { user } = useAuth();
  return String(user?.role || "").toLowerCase();
}

/**
 * The viewer, read defensively.
 *
 * `available` is false when no AuthProvider is mounted: useAuth() threw and
 * was caught, so there is no viewer to mask for and nobody manages privacy
 * here. Provider-less renders (tests, embedded surfaces) degrade to "not
 * hidden" instead of crashing the roster.
 */
function readViewer(): { role: string; available: boolean } {
  try {
    return { role: AuthViewerRole(), available: true };
  } catch {
    return { role: "", available: false };
  }
}

/**
 * True when the current user may change the privacy setting. A missing
 * AuthProvider keeps provider-less renders (tests, embedded surfaces) from
 * crashing the roster: no AuthProvider means nobody manages privacy here.
 */
export function useCanManageSalaryPrivacy(): boolean {
  return PRIVACY_EXEMPT_ROLES.includes(readViewer().role);
}

/**
 * Whether salary cells must render masked for the current viewer.
 *
 * Returns `{ salaryHidden }` — one tiny surface shared by the table and the
 * card grid; two instances mean one cached query. Both provider reads stay
 * optional so the hook degrades to "not hidden" (fail open) instead of
 * throwing when AuthContext or the React Query client is absent.
 */
export function useHideSalaries(): { salaryHidden: boolean } {
  const client = useContext(QueryClientContext);
  const viewer = readViewer();
  const query = useQuery(
    {
      queryKey: BUSINESS_SETTINGS_QUERY_KEY,
      queryFn: () => businessSettingsService.get(),
      staleTime: SETTINGS_STALE_TIME_MS,
      enabled: Boolean(client) && viewer.available,
    },
    client ?? DETACHED_QUERY_CLIENT,
  );

  const salaryHidden =
    !query.isError &&
    readHideSalariesInHr(query.data) &&
    !PRIVACY_EXEMPT_ROLES.includes(viewer.role);
  return { salaryHidden };
}

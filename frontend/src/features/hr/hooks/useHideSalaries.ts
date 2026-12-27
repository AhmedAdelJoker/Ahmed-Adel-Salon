import { useQuery } from "@tanstack/react-query";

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
 */

/** Roles that always see real salaries. Role casing varies across the app. */
const PRIVACY_EXEMPT_ROLES = ["owner", "admin"];

const SETTINGS_STALE_TIME_MS = 5 * 60 * 1000;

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
 * True when the current user may change the privacy setting. The try/catch
 * keeps provider-less renders (tests, embedded surfaces) from crashing the
 * roster: no AuthProvider means nobody manages privacy here.
 */
export function useCanManageSalaryPrivacy(): boolean {
  let role = "";
  try {
    // eslint-disable-next-line react-hooks/rules-of-hooks -- fail-open by design: provider presence is static per mount tree (see header)
    const { user } = useAuth();
    role = String(user?.role || "").toLowerCase();
  } catch {
    role = "";
  }
  return PRIVACY_EXEMPT_ROLES.includes(role);
}

/**
 * Whether salary cells must render masked for the current viewer.
 *
 * Returns `{ salaryHidden }` — one tiny surface shared by the table and the
 * card grid; two instances mean one cached query. Both provider reads are
 * guarded so the hook degrades to "not hidden" (fail open) instead of
 * throwing when AuthContext or the React Query client is absent.
 */
export function useHideSalaries(): { salaryHidden: boolean } {
  let salaryHidden = false;
  try {
    // eslint-disable-next-line react-hooks/rules-of-hooks -- fail-open by design: provider presence is static per mount tree (see header)
    const { user } = useAuth();
    // eslint-disable-next-line react-hooks/rules-of-hooks -- fail-open by design: provider presence is static per mount tree (see header)
    const query = useQuery({
      queryKey: BUSINESS_SETTINGS_QUERY_KEY,
      queryFn: () => businessSettingsService.get(),
      staleTime: SETTINGS_STALE_TIME_MS,
    });
    const role = String(user?.role || "").toLowerCase();
    salaryHidden =
      !query.isError &&
      readHideSalariesInHr(query.data) &&
      !PRIVACY_EXEMPT_ROLES.includes(role);
  } catch {
    // No QueryClient/AuthProvider mounted — fail open (see header comment).
    salaryHidden = false;
  }
  return { salaryHidden };
}

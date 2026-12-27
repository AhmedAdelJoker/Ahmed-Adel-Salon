import { describe, it, expect, vi, beforeEach } from "vitest";
import "@/i18n";
import {
  act,
  render,
  renderHook,
  screen,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import i18n from "@/i18n";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

import {
  EmployeeCardGrid,
  EmployeeTable,
  formatEmployeeMoney,
  useHideSalaries,
} from "@/features/hr";
import { getIntlLocale } from "@/lib/format/locale";
import type { EmployeeRecord } from "@/types/employee";

/**
 * F-10 — optional salary hiding in HR tables (privacy).
 *
 * Policy under test: when the business setting `hide_salaries_in_hr` is on,
 * every role except owner/admin sees the masked label instead of the salary
 * AND the salary-derived commission; owner/admin always see real values; the
 * setting off (default) changes nothing. Settings reads fail OPEN (a failed
 * or missing settings fetch must never mask salaries — that is today's
 * behavior), and the hook tolerates missing AuthContext/QueryClient
 * providers so embedded renders cannot crash the roster.
 *
 * The settings-toggle tests cover the FALLBACK placement (the owner/admin
 * switch at the top of the EmployeeTable container): the Settings page has no
 * HR section and the attendance policy dialog persists to a different backend
 * domain, so the toggle lives in the roster and writes through
 * businessSettingsService.updateShop.
 *
 * New UI text is asserted via `i18n.t(...)` lookups so the suite passes both
 * before and after the i18n staging merge (unmerged keys resolve to the key
 * itself, exactly like the component renders them).
 */

const mocks = vi.hoisted(() => ({
  role: "owner" as string,
  /** Simulates "no AuthProvider mounted" (useAuth throws). */
  authThrows: false,
  settings: null as unknown,
  settingsError: null as Error | null,
  /** When set, useHideSalaries returns this instead of computing. */
  hiddenOverride: undefined as boolean | undefined,
  getSettings: vi.fn(),
  updateShop: vi.fn(),
}));

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => {
    if (mocks.authThrows) {
      throw new Error("useAuth must be used within AuthProvider");
    }
    return { user: { role: mocks.role } };
  },
}));

vi.mock("@/context/UIContext", () => ({
  useUI: () => ({ openEmployeeQuickView: vi.fn() }),
}));

vi.mock("@/services/businessSettingsService", () => ({
  businessSettingsService: {
    get: (...args: unknown[]) => mocks.getSettings(...args),
    updateShop: (...args: unknown[]) => mocks.updateShop(...args),
  },
}));

// The hook module is mocked so the component tests can force a masked /
// unmasked state; anything that does NOT set `hiddenOverride` runs the REAL
// hook (integration coverage of policy + defensive reads).
vi.mock("@/features/hr/hooks/useHideSalaries", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/features/hr/hooks/useHideSalaries")>();
  return {
    ...actual,
    useHideSalaries: () =>
      mocks.hiddenOverride === undefined
        ? actual.useHideSalaries()
        : { salaryHidden: mocks.hiddenOverride },
  };
});

/** Same lookup the components perform (owner namespace). */
function tr(key: string, options?: Record<string, unknown>): string {
  return i18n.t(key, { ns: "owner", ...options }) as string;
}

const withQueryClient = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider
    client={
      new QueryClient({ defaultOptions: { queries: { retry: false } } })
    }
  >
    {children}
  </QueryClientProvider>
);

const employee = {
  id: 1,
  fullName: "أحمد علي",
  jobTitle: "barber",
  status: "active",
  phonePrimary: "01000000001",
  baseSalary: 5000,
  commissionRate: 2,
  profileImageUrl: "",
} as unknown as EmployeeRecord;

const language = i18n.resolvedLanguage || i18n.language || "ar";
const locale = getIntlLocale(language);
const moneyText = formatEmployeeMoney(5000, locale, language);

function renderTable() {
  return render(
    <MemoryRouter>
      <EmployeeTable
        employees={[employee]}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onArchive={vi.fn()}
      />
    </MemoryRouter>,
    { wrapper: withQueryClient },
  );
}

function renderCards() {
  return render(
    <MemoryRouter>
      <EmployeeCardGrid
        employees={[employee]}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onArchive={vi.fn()}
        onCreate={vi.fn()}
      />
    </MemoryRouter>,
    { wrapper: withQueryClient },
  );
}

/**
 * Installs a deferred settings fetch and returns its resolve/reject handles.
 * React Query may start the first fetch through its notify manager rather
 * than synchronously on mount, so every fetch pushes its handles into a
 * queue and callers wait (waitFor) until the fetch actually started before
 * settling — otherwise a settle could resolve a promise that was never
 * wired to the query.
 */
function installDeferredSettingsFetch(role: string) {
  mocks.role = role;
  const pending: Array<{
    resolve: (value: unknown) => void;
    reject: (error: Error) => void;
  }> = [];
  mocks.getSettings.mockImplementation(
    () =>
      new Promise((resolve, reject) => {
        pending.push({ resolve, reject });
      }),
  );
  return pending;
}

/**
 * Renders the hook with a deferred settings fetch so "stays false" assertions
 * are evaluated AFTER the query resolves (otherwise the initial false would
 * pass vacuously).
 */
async function renderHookWithDeferredSettings(role: string) {
  const pending = installDeferredSettingsFetch(role);
  const { result } = renderHook(() => useHideSalaries(), {
    wrapper: withQueryClient,
  });
  await waitFor(() => expect(mocks.getSettings).toHaveBeenCalled());
  return {
    result,
    // React Query's notify manager flushes query updates in a setTimeout
    // macrotask queued AFTER the promise resolution, so a single act microtask
    // flush is not enough: yield across several timer ticks INSIDE act so the
    // observer's setState (and the re-render) land while act is still open.
    settle: async (value: unknown) => {
      await act(async () => {
        pending.forEach((p) => p.resolve(value));
        for (let i = 0; i < 5; i++) {
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      });
    },
    fail: async (error: Error) => {
      await act(async () => {
        pending.forEach((p) => p.reject(error));
        for (let i = 0; i < 5; i++) {
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      });
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.role = "owner";
  mocks.authThrows = false;
  mocks.settings = null;
  mocks.settingsError = null;
  mocks.hiddenOverride = undefined;
  mocks.getSettings.mockImplementation(async () => {
    if (mocks.settingsError) throw mocks.settingsError;
    return mocks.settings;
  });
  mocks.updateShop.mockResolvedValue({});
});

describe("useHideSalaries masking policy", () => {
  it("masks managers when the setting is on", async () => {
    const { result, settle } = await renderHookWithDeferredSettings("manager");
    await settle({ hide_salaries_in_hr: true });
    expect(result.current.salaryHidden).toBe(true);
  });

  it("reads the camelCase alias hideSalariesInHr too", async () => {
    const { result, settle } = await renderHookWithDeferredSettings("manager");
    await settle({ hideSalariesInHr: true });
    expect(result.current.salaryHidden).toBe(true);
  });

  it("never masks owner/admin, even with the setting on (any role casing)", async () => {
    const owner = await renderHookWithDeferredSettings("owner");
    await owner.settle({ hide_salaries_in_hr: true });
    expect(owner.result.current.salaryHidden).toBe(false);

    const admin = await renderHookWithDeferredSettings("ADMIN");
    await admin.settle({ hide_salaries_in_hr: true });
    expect(admin.result.current.salaryHidden).toBe(false);
  });

  it("changes nothing when the setting is off", async () => {
    const { result, settle } = await renderHookWithDeferredSettings("manager");
    await settle({ hide_salaries_in_hr: false });
    expect(result.current.salaryHidden).toBe(false);
  });

  it("treats a missing field as off (snake, camel, or absent)", async () => {
    const missing = await renderHookWithDeferredSettings("manager");
    await missing.settle({});
    expect(missing.result.current.salaryHidden).toBe(false);

    const nullRow = await renderHookWithDeferredSettings("accountant");
    await nullRow.settle(null);
    expect(nullRow.result.current.salaryHidden).toBe(false);
  });

  it("fails OPEN when the settings query errors", async () => {
    const { result, fail } = await renderHookWithDeferredSettings("manager");
    await fail(new Error("settings down"));
    expect(result.current.salaryHidden).toBe(false);
  });

  it("fails open when no AuthProvider is mounted", () => {
    mocks.authThrows = true;
    mocks.settings = { hide_salaries_in_hr: true };
    const { result } = renderHook(() => useHideSalaries(), {
      wrapper: withQueryClient,
    });
    expect(result.current.salaryHidden).toBe(false);
  });

  it("fails open when no QueryClient provider is mounted", () => {
    mocks.settings = { hide_salaries_in_hr: true };
    const { result } = renderHook(() => useHideSalaries());
    expect(result.current.salaryHidden).toBe(false);
  });
});

describe("EmployeeTable salary masking", () => {
  it("shows the masked label instead of money AND commission when hidden", () => {
    mocks.hiddenOverride = true;
    mocks.role = "manager";
    renderTable();

    const masked = tr("hr.salaryHidden");
    // Desktop cell + mobile block both mask (jsdom renders both layouts).
    expect(screen.getAllByText(masked).length).toBeGreaterThan(0);
    expect(screen.queryByText(moneyText)).toBeNull();
    // Commission is salary-derived: masked consistently with the salary.
    expect(screen.queryByText("2%")).toBeNull();
  });

  it("shows the formatted money and commission when not hidden", () => {
    mocks.hiddenOverride = false;
    mocks.role = "manager";
    renderTable();

    expect(screen.getAllByText(moneyText).length).toBeGreaterThan(0);
    expect(screen.queryByText(tr("hr.salaryHidden"))).toBeNull();
  });

  it("masks through the real hook + settings service for a manager (integration)", async () => {
    const pending = installDeferredSettingsFetch("manager");
    renderTable();
    await waitFor(() => expect(mocks.getSettings).toHaveBeenCalled());

    await act(async () => {
      pending.forEach((p) => p.resolve({ hide_salaries_in_hr: true }));
      for (let i = 0; i < 5; i++) {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    });
    expect(screen.getAllByText(tr("hr.salaryHidden")).length).toBeGreaterThan(
      0,
    );
    expect(screen.queryByText(moneyText)).toBeNull();
  });

  it("keeps real money through the real hook for an owner (integration)", async () => {
    const pending = installDeferredSettingsFetch("owner");
    renderTable();
    await waitFor(() => expect(mocks.getSettings).toHaveBeenCalled());

    await act(async () => {
      pending.forEach((p) => p.resolve({ hide_salaries_in_hr: true }));
      for (let i = 0; i < 5; i++) {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    });
    expect(screen.getAllByText(moneyText).length).toBeGreaterThan(0);
    expect(screen.queryByText(tr("hr.salaryHidden"))).toBeNull();
  });
});

describe("EmployeeCardGrid salary masking", () => {
  it("masks the salary tile (and commission tile) when hidden", () => {
    mocks.hiddenOverride = true;
    mocks.role = "manager";
    renderCards();

    expect(screen.getAllByText(tr("hr.salaryHidden")).length).toBeGreaterThan(
      0,
    );
    expect(screen.queryByText(moneyText)).toBeNull();
    expect(screen.queryByText("2%")).toBeNull();
  });
});

describe("privacy toggle (fallback placement at the top of the roster)", () => {
  it("renders for owner and saves the new field through the settings service", async () => {
    mocks.role = "owner";
    mocks.settings = { hideSalariesInHr: false };
    renderTable();

    const toggle = await screen.findByRole("switch");
    await waitFor(() => expect(toggle).toBeEnabled());
    expect(toggle).toHaveAttribute("aria-checked", "false");

    fireEvent.click(toggle);
    await waitFor(() =>
      expect(mocks.updateShop).toHaveBeenCalledWith({
        hide_salaries_in_hr: true,
      }),
    );
  });

  it("renders for uppercase ADMIN (role casing is normalized)", () => {
    mocks.role = "ADMIN";
    renderTable();
    expect(screen.getByRole("switch")).toBeTruthy();
  });

  it("does not render for manager or accountant", () => {
    mocks.role = "manager";
    renderTable();
    expect(screen.queryByRole("switch")).toBeNull();

    mocks.role = "accountant";
    renderTable();
    expect(screen.queryByRole("switch")).toBeNull();
  });
});

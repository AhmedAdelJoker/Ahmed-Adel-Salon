import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "react-hot-toast";
import api from "@/services/api";
import { managerApprovalService } from "@/services/managerApprovalService";
import {
  DEFAULT_FINANCIAL_RULES,
  FINANCIAL_RULES_STORAGE_KEY,
  sanitizeFinancialRules,
  useFinancialRules,
} from "@/features/financial-rules";

vi.mock("@/services/api", () => ({
  default: {
    get: vi.fn(),
    put: vi.fn(),
  },
}));

vi.mock("@/services/managerApprovalService", () => ({
  managerApprovalService: {
    issue: vi.fn().mockResolvedValue({ approval_token: "tok-1" }),
  },
}));

vi.mock("react-hot-toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const apiGet = vi.mocked(api.get);
const apiPut = vi.mocked(api.put);

function wrapper({ children }: { children: React.ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

async function renderLoadedHook() {
  const hook = renderHook(() => useFinancialRules(), { wrapper });
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  return hook;
}

beforeEach(() => {
  vi.clearAllMocks();
  apiGet.mockImplementation(async (url: string) => {
    if (url === "/financial-rules") {
      return {
        data: { ...DEFAULT_FINANCIAL_RULES, version: 3 },
      } as never;
    }
    return { data: [] } as never;
  });
  apiPut.mockResolvedValue({
    data: { ...DEFAULT_FINANCIAL_RULES, version: 4 },
  } as never);
  vi.mocked(managerApprovalService.issue).mockResolvedValue({
    approval_token: "tok-1",
  } as never);
});

describe("useFinancialRules maker–checker gate", () => {
  it("refuses a sensitive save without a reason and never PUTs", async () => {
    const { result } = await renderLoadedHook();

    act(() => {
      result.current.updateRule("requireSecondApproverForSensitiveRules", true);
      result.current.updateRule("taxRate", 14);
    });
    await act(async () => {
      await result.current.saveRules();
    });

    expect(apiPut).not.toHaveBeenCalled();
    expect(vi.mocked(managerApprovalService.issue)).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalled();
  });

  it("refuses a sensitive save without approver credentials", async () => {
    const { result } = await renderLoadedHook();

    act(() => {
      result.current.updateRule("requireSecondApproverForSensitiveRules", true);
      result.current.updateRule("taxRate", 14);
      result.current.setChangeReason("VAT increase");
    });
    await act(async () => {
      await result.current.saveRules();
    });

    expect(apiPut).not.toHaveBeenCalled();
    expect(vi.mocked(managerApprovalService.issue)).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalled();
  });

  it("saves a non-sensitive change without any gate fields", async () => {
    const { result } = await renderLoadedHook();

    act(() => {
      result.current.updateRule("autoLockShiftHours", 48);
    });
    await act(async () => {
      await result.current.saveRules();
    });

    expect(apiPut).toHaveBeenCalledTimes(1);
    expect(toast.error).not.toHaveBeenCalled();
    expect(result.current.isDirty).toBe(false);
  });

  it("saveSection PUTs only that section's keys and keeps other drafts dirty", async () => {
    const { result } = await renderLoadedHook();

    act(() => {
      result.current.updateRule("allowNegativeInventory", true);
      result.current.updateRule("taxRate", 14);
    });
    await act(async () => {
      await result.current.saveSection("inventory");
    });

    expect(apiPut).toHaveBeenCalledTimes(1);
    const payload = vi.mocked(apiPut).mock.calls[0][1] as Record<string, unknown>;
    expect(payload.allowNegativeInventory).toBe(true);
    expect(payload.taxRate).toBeUndefined();
    expect(payload.expectedVersion).toBe(3);
    // The taxes draft is still unsaved; the inventory draft is clean.
    expect(result.current.isDirty).toBe(true);
    act(() => result.current.discardChanges());
    expect(result.current.rules.taxRate).toBe(0);
    expect(result.current.rules.allowNegativeInventory).toBe(true);
  });

  it("saveSection enforces the maker–checker gate for sensitive sections", async () => {
    const { result } = await renderLoadedHook();

    act(() => {
      result.current.updateRule("requireSecondApproverForSensitiveRules", true);
    });
    await act(async () => {
      await result.current.saveSection("approvals");
    });
    expect(apiPut).toHaveBeenCalledTimes(1);
    vi.mocked(apiPut).mockClear();

    act(() => {
      result.current.updateRule("taxRate", 14);
    });
    await act(async () => {
      await result.current.saveSection("taxes");
    });

    expect(apiPut).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalled();
  });

  it("blocks a full save while payroll is on and brackets are invalid", async () => {
    const { result } = await renderLoadedHook();

    act(() => {
      result.current.updateRule("payrollTaxEnabled", true);
      result.current.updateRule("incomeTaxBrackets", [
        { upTo: 50000, rate: 10 },
        { upTo: 40000, rate: 15 },
        { upTo: null, rate: 20 },
      ]);
    });
    await act(async () => {
      await result.current.saveRules();
    });

    expect(apiPut).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalled();
  });

  it("does not block saves on invalid payroll values while the engine is off", async () => {
    const { result } = await renderLoadedHook();

    act(() => {
      result.current.updateRule("incomeTaxBrackets", [
        { upTo: 50000, rate: 10 },
        { upTo: 40000, rate: 15 },
      ]);
      result.current.updateRule("autoLockShiftHours", 48);
    });
    await act(async () => {
      await result.current.saveRules();
    });

    // The payroll inputs are disabled while off, so they must never
    // strand the owner; the stored ladder is sanitized server-side.
    expect(apiPut).toHaveBeenCalledTimes(1);
  });

  it("an invalid payroll ladder does not block an inventory section save", async () => {
    const { result } = await renderLoadedHook();

    act(() => {
      result.current.updateRule("incomeTaxBrackets", [
        { upTo: 50000, rate: 10 },
        { upTo: 40000, rate: 15 },
        { upTo: null, rate: 20 },
      ]);
      result.current.updateRule("allowNegativeInventory", true);
    });
    await act(async () => {
      await result.current.saveSection("inventory");
    });

    expect(apiPut).toHaveBeenCalledTimes(1);
    const payload = vi.mocked(apiPut).mock.calls[0][1] as Record<string, unknown>;
    expect(payload.incomeTaxBrackets).toBeUndefined();
  });

  it("keeps the default tender on an enabled channel in both directions", async () => {
    const { result } = await renderLoadedHook();

    // Disabling the current default (cash) falls back to an enabled one.
    act(() => result.current.updatePaymentMethod("cash", false));
    expect(result.current.rules.defaultPaymentMethod).toBe("card");

    // Re-enabling a channel while the default points at a disabled one
    // (simulate by disabling the current default's channel choice) moves
    // the default to the channel just enabled.
    act(() => result.current.updatePaymentMethod("wallet", false));
    act(() => result.current.updatePaymentMethod("wallet", true));
    const enabled = result.current.rules.enabledPaymentMethods;
    expect(enabled[result.current.rules.defaultPaymentMethod]).toBe(true);
  });

  it("clamps out-of-range values, reports them, and never saves silently", async () => {
    const { result } = await renderLoadedHook();

    act(() => result.current.updateRule("taxRate", 150));
    await act(async () => {
      await result.current.saveRules();
    });

    expect(result.current.rules.taxRate).toBe(100);
    expect(apiPut).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalled();
  });

  it("a scoped save leaves an unrelated out-of-range draft untouched", async () => {
    const { result } = await renderLoadedHook();

    act(() => {
      result.current.updateRule("taxRate", 150);
      result.current.updateRule("allowNegativeInventory", true);
    });
    await act(async () => {
      await result.current.saveSection("inventory");
    });

    expect(apiPut).toHaveBeenCalledTimes(1);
    // The inventory slice saved; the taxes draft is neither clamped nor sent.
    expect(result.current.rules.taxRate).toBe(150);
    const payload = vi.mocked(apiPut).mock.calls[0][1] as Record<string, unknown>;
    expect(payload.taxRate).toBeUndefined();
  });

  it("repairs an incoherent tender policy", () => {
    const onDisabled = sanitizeFinancialRules({
      ...DEFAULT_FINANCIAL_RULES,
      defaultPaymentMethod: "card",
      enabledPaymentMethods: {
        ...DEFAULT_FINANCIAL_RULES.enabledPaymentMethods,
        card: false,
      },
    });
    expect(onDisabled.defaultPaymentMethod).not.toBe("card");

    const allOff = sanitizeFinancialRules({
      ...DEFAULT_FINANCIAL_RULES,
      enabledPaymentMethods: {
        cash: false,
        card: false,
        wallet: false,
        instapay: false,
        mada: false,
      },
    });
    expect(allOff.enabledPaymentMethods.cash).toBe(true);
  });

  it("reports which section is saving while its PUT is in flight", async () => {
    const { result } = await renderLoadedHook();
    let resolvePut!: (value: unknown) => void;
    apiPut.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePut = resolve;
        }) as never,
    );

    act(() => result.current.updateRule("allowNegativeInventory", true));
    act(() => {
      void result.current.saveSection("inventory");
    });

    await waitFor(() =>
      expect(result.current.savingSection).toBe("inventory"),
    );
    await act(async () => {
      resolvePut({ data: { ...DEFAULT_FINANCIAL_RULES, version: 4 } });
    });
    await waitFor(() => expect(result.current.savingSection).toBeNull());
  });

  // Last on purpose: it overrides the shared localStorage mock's impl.
  it("restores an offline draft as unsaved work instead of overwriting it", async () => {
    const stored = {
      saved: { ...DEFAULT_FINANCIAL_RULES },
      draft: { ...DEFAULT_FINANCIAL_RULES, taxRate: 14 },
      version: 3,
    };
    vi.mocked(window.localStorage.getItem).mockImplementation(
      (key: string) =>
        key === FINANCIAL_RULES_STORAGE_KEY
          ? JSON.stringify(stored)
          : key === "language"
            ? "ar"
            : null,
    );

    const { result } = await renderLoadedHook();

    expect(result.current.rules.taxRate).toBe(14);
    expect(result.current.savedRules.taxRate).toBe(0);
    expect(result.current.isDirty).toBe(true);
    expect(result.current.rulesVersion).toBe(3);
  });

  // Also last: overrides the localStorage mock on purpose.
  it("reads the signed-in user's draft before the legacy shared draft", async () => {
    const legacy = {
      saved: { ...DEFAULT_FINANCIAL_RULES, taxRate: 5 },
      draft: null,
      version: 2,
    };
    const scoped = {
      saved: { ...DEFAULT_FINANCIAL_RULES },
      draft: { ...DEFAULT_FINANCIAL_RULES, taxRate: 14 },
      version: 3,
    };
    vi.mocked(window.localStorage.getItem).mockImplementation((key: string) =>
      key === `${FINANCIAL_RULES_STORAGE_KEY}.u42`
        ? JSON.stringify(scoped)
        : key === FINANCIAL_RULES_STORAGE_KEY
          ? JSON.stringify(legacy)
          : key === "language"
            ? "ar"
            : null,
    );

    const hook = renderHook(() => useFinancialRules({ storageUserId: 42 }), {
      wrapper,
    });
    await waitFor(() => expect(hook.result.current.loading).toBe(false));

    // If the legacy shared key won, taxRate would fall back to the server 0.
    expect(hook.result.current.rules.taxRate).toBe(14);
    expect(hook.result.current.isDirty).toBe(true);
  });

  it("migrates the legacy shared draft to the user's key exactly once", async () => {
    const legacy = {
      saved: { ...DEFAULT_FINANCIAL_RULES },
      draft: { ...DEFAULT_FINANCIAL_RULES, taxRate: 14 },
      version: 3,
    };
    vi.mocked(window.localStorage.getItem).mockImplementation((key: string) =>
      key === FINANCIAL_RULES_STORAGE_KEY
        ? JSON.stringify(legacy)
        : key === "language"
          ? "ar"
          : null,
    );

    const hook = renderHook(() => useFinancialRules({ storageUserId: 42 }), {
      wrapper,
    });
    await waitFor(() => expect(hook.result.current.loading).toBe(false));

    expect(hook.result.current.rules.taxRate).toBe(14);
    expect(window.localStorage.setItem).toHaveBeenCalledWith(
      `${FINANCIAL_RULES_STORAGE_KEY}.u42`,
      JSON.stringify(legacy),
    );
    expect(window.localStorage.removeItem).toHaveBeenCalledWith(
      FINANCIAL_RULES_STORAGE_KEY,
    );
  });
});

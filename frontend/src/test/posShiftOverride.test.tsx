import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";

const mocks = vi.hoisted(() => ({
  apiPost: vi.fn(),
  list: vi.fn(),
  open: vi.fn(),
  fetchShift: vi.fn(),
  refreshBalance: vi.fn(),
  toastError: vi.fn(),
  role: "manager",
  posState: {
    currentShift: null as Record<string, unknown> | null,
    isShopOpen: false,
    businessSettings: {},
  },
}));

vi.mock("@/pages/cashier/POS/POSContext", () => ({
  usePOS: () => ({
    currentShift: mocks.posState.currentShift,
    fetchShift: mocks.fetchShift,
    isShopOpen: mocks.posState.isShopOpen,
    businessSettings: mocks.posState.businessSettings,
  }),
  usePOSQueue: () => ({ readyAppointments: [] }),
}));

vi.mock("@/context/SalonContext", () => ({
  useSalon: () => ({
    drawerBalance: 0,
    valutBalance: 0,
    vaultCashBalance: 0,
    refreshBalance: mocks.refreshBalance,
  }),
}));

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ user: { id: 7, role: mocks.role } }),
}));

vi.mock("@/services/api", () => ({
  default: { post: mocks.apiPost, get: vi.fn() },
}));

vi.mock("@/services/posShiftService", () => ({
  posShiftService: {
    list: mocks.list,
    open: mocks.open,
    close: vi.fn(),
    currentStats: vi.fn(),
    shiftStats: vi.fn(),
  },
}));

vi.mock("@/features/pos/hooks/useShiftStats", () => ({
  useShiftStats: () => ({ liveStats: null, fetchStats: vi.fn() }),
}));

vi.mock("@/features/pos/shiftReport", () => ({
  printShiftReport: vi.fn(),
}));

vi.mock("@/features/pos/utils", () => ({
  isOpenShiftStatus: (shift: { status?: string } | null | undefined) =>
    Boolean(
      shift && ["open", "opened"].includes(String(shift.status || "open").toLowerCase()),
    ),
}));

vi.mock("@/hooks/useAppLocale", () => ({
  useIntlLocale: () => "ar-EG",
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string }) =>
      options?.defaultValue ?? key,
  }),
}));

vi.mock("react-hot-toast", () => {
  const toast = Object.assign(vi.fn(), {
    success: vi.fn(),
    error: mocks.toastError,
    loading: vi.fn(),
    dismiss: vi.fn(),
  });
  return { toast, Toaster: () => null };
});

import ShiftSidebar from "@/pages/cashier/POS/components/ShiftSidebar";

describe("ShiftSidebar outside-hours override (POS-08)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.role = "manager";
    mocks.posState.isShopOpen = false;
    mocks.posState.currentShift = null;
    mocks.list.mockResolvedValue([]);
    mocks.apiPost.mockResolvedValue({ data: {} });
    mocks.fetchShift.mockResolvedValue(undefined);
    mocks.refreshBalance.mockResolvedValue(undefined);
  });

  it("lets a manager open outside hours with a documented reason", async () => {
    render(<ShiftSidebar />);

    fireEvent.change(screen.getByLabelText(/سبب الفتح خارج الدوام/), {
      target: { value: "جرد نهاية الشهر" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /فتح الوردية رغم خارج الدوام/ }),
    );

    await waitFor(() =>
      expect(mocks.apiPost).toHaveBeenCalledWith("/pos-shifts/open", {
        opening_cash: 0,
        override_hours: true,
        override_reason: "جرد نهاية الشهر",
      }),
    );
  });

  it("keeps a manager from opening without a reason", () => {
    render(<ShiftSidebar />);

    expect(
      screen.getByRole("button", { name: /فتح الوردية رغم خارج الدوام/ }),
    ).toBeDisabled();
    expect(mocks.apiPost).not.toHaveBeenCalled();
  });

  it("keeps a cashier blocked outside hours", () => {
    mocks.role = "cashier";
    render(<ShiftSidebar />);

    expect(
      screen.queryByLabelText(/سبب الفتح خارج الدوام/),
    ).not.toBeInTheDocument();
    const button = screen.getByRole("button", {
      name: /shift_sidebar.shop_closed_button/,
    });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(mocks.apiPost).not.toHaveBeenCalled();
  });

  it("flags a shift that belongs to another operator", () => {
    mocks.posState.currentShift = {
      id: 11,
      user_id: 99,
      status: "open",
      user: { full_name: "كاشير آخر" },
    };
    render(<ShiftSidebar />);

    expect(screen.getByText(/وردية موظف آخر مفتوحة/)).toBeInTheDocument();
  });
});

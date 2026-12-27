/**
 * POS-07: switching mode / loading a session must never wipe a cart silently.
 *
 * `startSaleMode`/`loadSession` used to clear the sale while
 * `startQuickSale`/`resumeHeldSale` parked it. They now share one policy:
 * a non-empty cart is parked as a held sale first.
 */

import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { toastSuccess, toastError } = vi.hoisted(() => ({
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("react-hot-toast", () => ({
  toast: {
    success: (...args: unknown[]) => toastSuccess(...args),
    error: (...args: unknown[]) => toastError(...args),
  },
}));

vi.mock("@/context/SocketContext", () => ({
  useSocket: () => ({ socket: null }),
}));

vi.mock("@/context/SalonContext", () => ({
  useSalon: () => ({ refreshBalance: vi.fn() }),
}));

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1 } }),
}));

vi.mock("@/features/pos/hooks/usePOSCatalogQuery", () => ({
  usePOSCatalogQuery: () => ({
    categories: [],
    services: [],
    products: [],
    offers: [],
    barbers: [],
    businessSettings: null,
    loading: false,
    catalogError: null,
    fetchData: vi.fn(),
  }),
}));

vi.mock("@/features/pos/hooks/usePOSQueueQuery", () => ({
  usePOSQueueQuery: () => ({
    readyAppointments: [],
    readyAppointmentsLoading: false,
    readyAppointmentsError: null,
    fetchReadyAppointments: vi.fn(),
  }),
}));

vi.mock("@/features/pos/hooks/usePOSShiftQuery", () => ({
  usePOSShiftQuery: () => ({
    currentShift: null,
    setCurrentShift: vi.fn(),
    shiftLoading: false,
    shiftError: null,
    fetchShift: vi.fn(),
  }),
}));

vi.mock("@/features/pos/hooks/usePOSCatalogSearch", () => ({
  usePOSCatalogSearch: () => ({ isSearchActive: false, results: null }),
}));

vi.mock("@/features/pos/hooks/usePOSCustomerLookup", () => ({
  usePOSCustomerLookup: () => ({
    hydrateSessionCustomer: vi.fn(),
    loadCustomerById: vi.fn(),
    sessionCustomerRequest: { current: 0 },
  }),
}));

import { usePOSLogic } from "@/features/pos/hooks/usePOSLogic";
import type { CartItem } from "@/features/pos/types";

const cartItem = (overrides: Partial<CartItem> = {}): CartItem => ({
  id: 11,
  uid: "line-1",
  name: "Cut",
  price: 100,
  quantity: 1,
  type: "service",
  barberId: 3,
  barberName: "Barber",
  ...overrides,
});

const renderTill = () => renderHook(() => usePOSLogic());

beforeEach(() => {
  window.localStorage.clear();
  toastSuccess.mockClear();
  toastError.mockClear();
});

describe("POS sale transitions never drop a cart silently", () => {
  it("parks a non-empty cart before starting a sale mode", () => {
    const { result } = renderTill();
    act(() => result.current.setCart([cartItem()]));

    act(() => result.current.startSaleMode("products"));

    expect(result.current.heldSales).toHaveLength(1);
    expect(result.current.heldSales[0].snapshot.cart).toHaveLength(1);
    expect(result.current.cart).toEqual([]);
    expect(result.current.saleMode).toBe("products");
  });

  it("creates no held sale for an empty cart", () => {
    const { result } = renderTill();

    act(() => result.current.startSaleMode("products"));

    expect(result.current.heldSales).toHaveLength(0);
  });

  it("parks the sale in progress before loading a session", () => {
    const { result } = renderTill();
    act(() => result.current.setCart([cartItem()]));

    act(() =>
      result.current.loadSession({
        id: 7,
        customer_name: "Sara Ali",
        services: [],
      }),
    );

    expect(result.current.heldSales).toHaveLength(1);
    expect(result.current.activeAppointmentId).toBe(7);
    expect(result.current.cart).toEqual([]);
  });

  it("re-clicking the loaded session keeps its in-cart edits", () => {
    const { result } = renderTill();
    act(() =>
      result.current.loadSession({
        id: 7,
        customer_name: "Sara Ali",
        services: [],
      }),
    );
    act(() => result.current.setCart([cartItem()]));

    act(() =>
      result.current.loadSession({
        id: 7,
        customer_name: "Sara Ali",
        services: [],
      }),
    );

    expect(result.current.heldSales).toHaveLength(0);
    expect(result.current.cart).toHaveLength(1);
  });

  it("parks the cart when returning to the queue with park:true", () => {
    const { result } = renderTill();
    act(() => result.current.setCart([cartItem()]));

    act(() => result.current.resetPOS({ silent: true, park: true }));

    expect(result.current.heldSales).toHaveLength(1);
    expect(result.current.saleMode).toBe("idle");
  });

  it("keeps the hard reset after a committed sale (no park)", () => {
    const { result } = renderTill();
    act(() => result.current.setCart([cartItem()]));

    act(() => result.current.resetPOS({ silent: true }));

    expect(result.current.heldSales).toHaveLength(0);
    expect(result.current.cart).toEqual([]);
  });

  it("still parks the cart on a quick sale", () => {
    const { result } = renderTill();
    act(() => result.current.setCart([cartItem()]));

    act(() => result.current.startQuickSale());

    expect(result.current.heldSales).toHaveLength(1);
  });
});

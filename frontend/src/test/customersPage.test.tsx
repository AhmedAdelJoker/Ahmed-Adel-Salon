/**
 * Main-path coverage for the customers page (AUDIT V3.1 CUST-21), plus the
 * accessibility contract of its controls (CUST-22) and the stable segment
 * identity shared by state/URL/saved views (CUST-24).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import "@/i18n";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import i18n from "@/i18n";
import api from "@/services/api";
import Customers from "@/pages/cashier/Customers";
import {
  CustomerFormDialog,
  normalizeCustomerSegment,
} from "@/features/customers";

vi.mock("react-hot-toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ user: { role: "owner", username: "owner1" } }),
}));

vi.mock("@/features/operational-reports", () => ({
  SavedViewsMenu: () => null,
}));

const CUSTOMERS = [
  {
    customer_id: 1,
    first_name: "أحمد",
    last_name: "عادل",
    phone: "01000000001",
    visits_count: 12,
    lifetime_spend: 500,
    current_tier: "Gold",
  },
  {
    customer_id: 2,
    first_name: "منى",
    last_name: "سالم",
    phone: "01000000002",
    visits_count: 1,
    lifetime_spend: 0,
    current_tier: "Bronze",
  },
];

const STATS = {
  total: 2,
  vip_count: 1,
  regular_count: 0,
  new_count: 1,
  avg_spend: 250,
  duplicate_group_count: 0,
  duplicate_customer_count: 0,
  duplicates_truncated: false,
};

function mockApi() {
  const get = vi.fn((url: string) => {
    if (url === "/customers/stats") {
      return Promise.resolve({ data: STATS });
    }
    return Promise.resolve({
      data: CUSTOMERS,
      headers: { "x-total-count": String(CUSTOMERS.length) },
    });
  });
  api.get = get as any;
}

function renderPage(entry = "/customers") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Customers />
    </MemoryRouter>,
  );
}

function listCalls() {
  return vi
    .mocked(api.get)
    .mock.calls.filter(([url]) => url === "/customers")
    .map(([, config]) => config as { params?: Record<string, unknown> });
}

describe("Customers page", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await i18n.changeLanguage("ar");
    mockApi();
    api.post = vi.fn().mockResolvedValue({ data: {} });
    api.put = vi.fn().mockResolvedValue({ data: {} });
    api.delete = vi.fn().mockResolvedValue({ data: {} });
  });

  it("loads the customer list and the system-wide KPIs", async () => {
    renderPage();

    expect(await screen.findByText("أحمد عادل")).toBeTruthy();
    expect(screen.getByText("منى سالم")).toBeTruthy();
    expect(api.get).toHaveBeenCalledWith("/customers/stats");
    // Filtered total comes from X-Total-Count, not the loaded page length.
    expect(listCalls()[0]?.params).toMatchObject({
      limit: 10,
      offset: 0,
      segment: "all",
    });
  });

  it("debounces search into the server query and resets to the first page", async () => {
    renderPage();
    await screen.findByText("أحمد عادل");

    fireEvent.change(
      screen.getByRole("textbox", { name: "البحث في العملاء" }),
      { target: { value: "عادل" } },
    );

    await waitFor(
      () =>
        expect(
          listCalls().some((call) => call.params?.q === "عادل"),
        ).toBe(true),
      { timeout: 2500 },
    );
  });

  it("keeps the segment filter when the language changes", async () => {
    renderPage();
    await screen.findByText("أحمد عادل");

    fireEvent.click(screen.getByRole("button", { name: /عميل دائم/ }));
    await waitFor(() =>
      expect(
        listCalls().some((call) => call.params?.segment === "vip"),
      ).toBe(true),
    );

    await act(async () => {
      await i18n.changeLanguage("en");
    });

    // The label is translated at render time; the active filter is still the
    // legacy `vip` enum value, now displayed as "Frequent".
    expect(
      screen.getByRole("button", { name: /Frequent/ }).getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("normalizes legacy Arabic saved-view segments onto the stable enum", () => {
    expect(normalizeCustomerSegment("vip")).toBe("vip");
    expect(normalizeCustomerSegment("VIP")).toBe("vip");
    expect(normalizeCustomerSegment("منتظم")).toBe("regular");
    expect(normalizeCustomerSegment("جديد")).toBe("new");
    expect(normalizeCustomerSegment("الكل")).toBe("all");
    expect(normalizeCustomerSegment("unknown")).toBe("all");
    expect(normalizeCustomerSegment(null)).toBe("all");
  });

  it("names the toolbar controls and exposes the view toggle state", async () => {
    renderPage();
    await screen.findByText("أحمد عادل");

    expect(
      screen.getByRole("textbox", { name: "البحث في العملاء" }),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("button", { name: "عرض بطاقات" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    expect(
      screen
        .getByRole("button", { name: "عرض جدول" })
        .getAttribute("aria-pressed"),
    ).toBe("false");

    fireEvent.click(screen.getByRole("button", { name: "عرض جدول" }));

    await waitFor(() =>
      expect(
        screen
          .getByRole("button", { name: "عرض جدول" })
          .getAttribute("aria-pressed"),
      ).toBe("true"),
    );
  });

  it("labels selection checkboxes with the customer name", async () => {
    renderPage();
    await screen.findByText("أحمد عادل");

    expect(
      screen.getByRole("checkbox", { name: "تحديد أحمد عادل" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("checkbox", { name: "تحديد منى سالم" }),
    ).toBeTruthy();
  });

  it("ignores a stale list response that arrives after a newer one (CUST-09)", async () => {
    const pending: Array<(value: unknown) => void> = [];
    api.get = vi.fn((url: string) => {
      if (url === "/customers/stats") return Promise.resolve({ data: STATS });
      return new Promise((resolve) => pending.push(resolve));
    }) as any;

    renderPage();

    // First load must settle before the toolbar exists.
    await waitFor(() => expect(pending).toHaveLength(1));
    await act(async () => {
      pending[0]({
        data: CUSTOMERS,
        headers: { "x-total-count": String(CUSTOMERS.length) },
      });
    });
    await screen.findByText("أحمد عادل");

    // Two overlapping list requests: frequent first, then returning.
    fireEvent.click(screen.getByRole("button", { name: /عميل دائم/ }));
    await waitFor(() => expect(pending).toHaveLength(2));
    fireEvent.click(screen.getByRole("button", { name: /عميل متكرر/ }));
    await waitFor(() => expect(pending).toHaveLength(3));

    // The newer request resolves first…
    await act(async () => {
      pending[2]({
        data: [CUSTOMERS[1]],
        headers: { "x-total-count": "1" },
      });
    });
    expect(await screen.findByText("منى سالم")).toBeTruthy();

    // …then the superseded VIP request resolves late with different rows.
    await act(async () => {
      pending[1]({
        data: [CUSTOMERS[0]],
        headers: { "x-total-count": "1" },
      });
    });

    expect(screen.getByText("منى سالم")).toBeTruthy();
    expect(screen.queryByText("أحمد عادل")).toBeNull();
  });

  it("links every customer form label to its input", () => {
    render(
      <CustomerFormDialog
        open
        onOpenChange={vi.fn()}
        editing={null}
        form={{ name: "", phone: "", phone2: "" }}
        setForm={vi.fn()}
        loading={false}
        isSaving={false}
        onSubmit={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByRole("textbox", { name: /الاسم الكامل/ })).toBeTruthy();
    expect(screen.getByRole("textbox", { name: /رقم الجوال/ })).toBeTruthy();
    expect(
      screen.getByRole("textbox", { name: /رقم إضافي/ }),
    ).toBeTruthy();
  });
});

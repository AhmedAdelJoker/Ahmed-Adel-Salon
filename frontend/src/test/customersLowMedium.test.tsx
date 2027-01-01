/**
 * AUDIT V3.1 customers Low/Medium batch (CUST-08/18/27/30/33).
 *
 * These pin user-visible behavior: URL round-trips, page-scoped selection,
 * busy feedback, honest bulk-archive feedback and pagination totals.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import "@/i18n";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  MemoryRouter,
  useLocation,
  useNavigate,
} from "react-router-dom";
import i18n from "@/i18n";
import api from "@/services/api";
import { toast } from "react-hot-toast";
import Customers from "@/pages/cashier/Customers";
import CustomerCards from "@/features/customers/components/CustomerCards";
import CustomerPagination from "@/features/customers/components/CustomerPagination";
import CustomerTable from "@/features/customers/components/CustomerTable";
import type { Customer } from "@/features/customers/types";

vi.mock("react-hot-toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ user: { role: "owner", username: "owner1" } }),
}));

vi.mock("@/features/operational-reports", () => ({
  SavedViewsMenu: () => null,
}));

const CUSTOMERS: Customer[] = [
  {
    customer_id: 1,
    first_name: "أحمد",
    last_name: "عادل",
    phone: "01000000001",
    loyalty_points: 0,
    lifetime_spend: 500,
    visits_count: 12,
    current_tier: "Gold",
    cancellation_count: 0,
    created_at: "2026-01-01T10:00:00",
  },
  {
    customer_id: 2,
    first_name: "منى",
    last_name: "سالم",
    phone: "01000000002",
    loyalty_points: 0,
    lifetime_spend: 0,
    visits_count: 1,
    current_tier: "Bronze",
    cancellation_count: 0,
    created_at: "2026-01-02T10:00:00",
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
  api.get = vi.fn((url: string) => {
    if (url === "/customers/stats") return Promise.resolve({ data: STATS });
    return Promise.resolve({
      data: CUSTOMERS,
      headers: { "x-total-count": "25" },
    });
  }) as any;
}

function listCalls() {
  return vi
    .mocked(api.get)
    .mock.calls.filter(([url]) => url === "/customers")
    .map(([, config]) => config as { params?: Record<string, unknown> });
}

function LocationProbe() {
  const location = useLocation();
  return <span data-testid="location">{location.search}</span>;
}

function BackButton() {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate(-1)}>
      back
    </button>
  );
}

function renderPage(entry = "/customers", initialIndex = 0, entries?: string[]) {
  return render(
    <MemoryRouter
      initialEntries={entries ?? [entry]}
      initialIndex={initialIndex}
    >
      <Customers />
      <LocationProbe />
      <BackButton />
    </MemoryRouter>,
  );
}

describe("customers Low/Medium batch", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await i18n.changeLanguage("ar");
    mockApi();
    api.post = vi.fn().mockResolvedValue({ data: {} });
    api.put = vi.fn().mockResolvedValue({ data: {} });
    api.delete = vi.fn().mockResolvedValue({ data: {} });
  });

  it("restores a deep link and preserves unknown params (CUST-08)", async () => {
    renderPage("/customers?q=عادل&page=3&segment=vip&view=table&foo=bar");
    await screen.findByText("أحمد عادل");

    expect(listCalls()[0]?.params).toMatchObject({
      q: "عادل",
      segment: "vip",
      offset: 20,
    });

    // Past the 450ms debounce: the restored page must not bounce to 1.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 600));
    });
    expect(listCalls().every((call) => call.params?.offset === 20)).toBe(true);
    expect(screen.getByTestId("location").textContent).toContain("foo=bar");
  });

  it("applies back navigation to the list state (CUST-08)", async () => {
    renderPage(undefined, 1, [
      "/customers?page=1",
      "/customers?segment=vip&page=2",
    ]);
    await screen.findByText("أحمد عادل");
    expect(listCalls()[0]?.params).toMatchObject({ segment: "vip", offset: 10 });

    fireEvent.click(screen.getByRole("button", { name: "back" }));

    await waitFor(() =>
      expect(
        listCalls().some(
          (call) => call.params?.segment === "all" && call.params?.offset === 0,
        ),
      ).toBe(true),
    );
    expect(
      screen
        .getByRole("button", { name: /عميل دائم/ })
        .getAttribute("aria-pressed"),
    ).toBe("false");
  });

  it("clears the selection when the page changes (CUST-18)", async () => {
    renderPage();
    await screen.findByText("أحمد عادل");

    fireEvent.click(
      screen.getByRole("checkbox", { name: "تحديد أحمد عادل" }),
    );
    expect(await screen.findByText(/تم تحديد 1 عميل/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "التالي" }));

    await waitFor(() =>
      expect(screen.queryByText(/تم تحديد 1 عميل/)).toBeNull(),
    );
  });

  it("marks the cards view busy while refetching (CUST-27)", () => {
    const { container } = render(
      <CustomerCards
        rows={CUSTOMERS}
        loading
        canArchive={false}
        onOpenDetails={vi.fn()}
        onDelete={vi.fn()}
      />,
    );

    expect(container.firstChild).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("status")).toBeTruthy();
    expect(screen.getByText("جاري تحميل العملاء...")).toBeTruthy();
  });

  it("does not claim success when bulk archive archived nothing (CUST-30)", async () => {
    renderPage();
    api.post = vi
      .fn()
      .mockResolvedValue({ data: { archived_ids: [], skipped_ids: [1] } });
    await screen.findByText("أحمد عادل");

    fireEvent.click(
      screen.getByRole("checkbox", { name: "تحديد أحمد عادل" }),
    );
    fireEvent.click(
      (await screen.findAllByRole("button", {
        name: "أرشفة العملاء المحددين",
      }))[0],
    );

    fireEvent.change(screen.getByLabelText("سبب الأرشفة"), {
      target: { value: "تنظيف" },
    });
    const confirmButtons = screen.getAllByRole("button", {
      name: "أرشفة العملاء المحددين",
    });
    fireEvent.click(confirmButtons[confirmButtons.length - 1]);

    await waitFor(() =>
      expect(vi.mocked(toast.error)).toHaveBeenCalledWith(
        "لم تتم أرشفة أي عميل — المحددون مؤرشفون بالفعل أو غير موجودين",
      ),
    );
    expect(vi.mocked(toast.success)).not.toHaveBeenCalled();
  });

  it("keeps loyalty tier and visit class as separate, explicit badges (CUST-12)", () => {
    // A gold-tier customer with few visits and a bronze-tier customer with
    // many: the two axes must disagree visibly instead of sharing "VIP".
    const rows: Customer[] = [
      { ...CUSTOMERS[0], visits_count: 3, current_tier: "Gold" },
      { ...CUSTOMERS[1], visits_count: 20, current_tier: "Bronze" },
    ];

    const cards = render(
      <CustomerCards
        rows={rows}
        canArchive={false}
        onOpenDetails={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    expect(within(cards.container).getByTitle("فئة الولاء: ذهبي")).toBeTruthy();
    expect(within(cards.container).getByText("عميل متكرر · 3 زيارة")).toBeTruthy();
    expect(within(cards.container).getByTitle("فئة الولاء: برونزي")).toBeTruthy();
    expect(within(cards.container).getByText("عميل دائم · 20 زيارة")).toBeTruthy();
    cards.unmount();

    const table = render(
      <CustomerTable
        rows={rows}
        loading={false}
        canArchive={false}
        onOpenDetails={vi.fn()}
        onNavigate={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    expect(within(table.container).getByTitle("فئة الولاء: ذهبي")).toBeTruthy();
    expect(within(table.container).getByText("عميل متكرر · 3 زيارة")).toBeTruthy();
    expect(within(table.container).getByTitle("فئة الولاء: برونزي")).toBeTruthy();
    expect(within(table.container).getByText("عميل دائم · 20 زيارة")).toBeTruthy();
  });

  it("renders pagination totals from props (CUST-33)", () => {
    const { rerender } = render(
      <CustomerPagination
        currentPage={2}
        totalPages={3}
        totalCount={25}
        filteredCount={10}
        onPage={vi.fn()}
      />,
    );
    expect(screen.getByText("25")).toBeTruthy();

    rerender(
      <CustomerPagination
        currentPage={2}
        totalPages={4}
        totalCount={40}
        filteredCount={10}
        onPage={vi.fn()}
      />,
    );
    expect(screen.getByText("40")).toBeTruthy();
    expect(screen.queryByText("25")).toBeNull();
  });
});

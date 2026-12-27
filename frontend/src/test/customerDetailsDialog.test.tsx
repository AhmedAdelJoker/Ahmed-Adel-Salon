/**
 * Customer 360° details dialog (AUDIT V3.1 CUST-31).
 *
 * The dialog fetches its own appointments/invoices through React Query, and
 * every section degrades to an honest "unavailable" (or empty) state instead
 * of a made-up zero. These tests also pin the mount boundary: the queries must
 * not run while the dialog is closed or in archive mode.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import "@/i18n";
import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import i18n from "@/i18n";
import api from "@/services/api";
import { CustomerDetailsDialog } from "@/features/customers";
import type { Customer } from "@/features/customers/types";

const CUSTOMER: Customer = {
  customer_id: 7,
  first_name: "ليلى",
  last_name: "حسن",
  phone: "01000000007",
  email: "layla@example.com",
  address: "القاهرة",
  notes: "تفضل العصر",
  loyalty_points: 120,
  lifetime_spend: 2500,
  visits_count: 8,
  current_tier: "Gold",
  cancellation_count: 1,
  created_at: "2025-03-04T10:00:00",
};

const APPOINTMENTS = [
  {
    id: 1,
    appointment_date: "2026-12-10T12:00:00",
    appointment_time: "14:30",
    status: "completed",
    barber_name: "كريم",
  },
  {
    id: 2,
    appointment_date: "2026-12-18T12:00:00",
    appointment_time: "11:00",
    status: "confirmed",
    employee_name: "منى",
  },
];

const INVOICES = [
  {
    id: 11,
    invoice_no: "INV-011",
    created_at: "2026-12-01T09:00:00",
    total_amount: 250,
    is_voided: false,
  },
  {
    id: 12,
    invoice_no: "INV-012",
    created_at: "2026-12-15T09:00:00",
    total_amount: 100,
    is_voided: true,
  },
];

function mockApi({
  appointments = APPOINTMENTS,
  invoices = INVOICES,
}: {
  appointments?: unknown[];
  invoices?: unknown[];
} = {}) {
  api.get = vi.fn((url: string) => {
    if (url === "/appointments") return Promise.resolve({ data: appointments });
    if (url === "/invoices") return Promise.resolve({ data: invoices });
    return Promise.resolve({ data: [] });
  }) as typeof api.get;
}

function renderDialog({
  open = true,
  customer = CUSTOMER,
  archived = false,
  withProvider = true,
}: {
  open?: boolean;
  customer?: Customer;
  archived?: boolean;
  withProvider?: boolean;
} = {}) {
  const dialog = (
    <CustomerDetailsDialog
      open={open}
      onOpenChange={vi.fn()}
      customer={customer}
      loading={false}
      onClose={vi.fn()}
      archived={archived}
      onRestore={archived ? vi.fn() : undefined}
    />
  );
  if (!withProvider) return render(dialog);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>{dialog}</QueryClientProvider>,
  );
}

describe("CustomerDetailsDialog 360° sections", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await i18n.changeLanguage("ar");
    mockApi();
  });

  it("shows account, loyalty and notes from the customer record", async () => {
    renderDialog();

    expect(
      screen.getByRole("region", { name: "بيانات الحساب" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("region", { name: "رصيد الولاء والفئة" }),
    ).toBeTruthy();
    expect(screen.getByRole("region", { name: "الملاحظات" })).toBeTruthy();
    expect(screen.getByText("layla@example.com")).toBeTruthy();
    expect(screen.getByText("القاهرة")).toBeTruthy();
    expect(screen.getByText("120 نقطة")).toBeTruthy();
    expect(screen.getByText("تفضل العصر")).toBeTruthy();

    // Let the two background queries settle before the test ends.
    await screen.findByText("INV-011");
  });

  it("renders the latest appointments and invoices fetched for the customer", async () => {
    renderDialog();

    const appointmentsRegion = screen.getByRole("region", {
      name: "آخر المواعيد",
    });
    expect(await within(appointmentsRegion).findByText(/منى/)).toBeTruthy();
    expect(within(appointmentsRegion).getByText("مؤكد")).toBeTruthy();
    // Newest appointment first.
    const rows = within(appointmentsRegion).getAllByRole("listitem");
    expect(rows[0].textContent).toContain("منى");

    const invoicesRegion = screen.getByRole("region", {
      name: "آخر الفواتير والمدفوعات",
    });
    expect(await within(invoicesRegion).findByText("INV-011")).toBeTruthy();
    expect(within(invoicesRegion).getByText("إجمالي المدفوع")).toBeTruthy();
    // The voided invoice is excluded from the paid total: 250, never 350.
    expect(within(invoicesRegion).getAllByText(/250/).length).toBeGreaterThan(
      0,
    );
    expect(within(invoicesRegion).queryByText(/350/)).toBeNull();
  });

  it("marks only the failed section as unavailable", async () => {
    api.get = vi.fn((url: string) => {
      if (url === "/appointments") return Promise.reject(new Error("boom"));
      return Promise.resolve({ data: INVOICES });
    }) as typeof api.get;

    renderDialog();

    const appointmentsRegion = screen.getByRole("region", {
      name: "آخر المواعيد",
    });
    expect(await within(appointmentsRegion).findByText("غير متاح")).toBeTruthy();

    const invoicesRegion = screen.getByRole("region", {
      name: "آخر الفواتير والمدفوعات",
    });
    expect(await within(invoicesRegion).findByText("INV-011")).toBeTruthy();
  });

  it("shows empty states when the customer has no appointments or invoices", async () => {
    mockApi({ appointments: [], invoices: [] });
    renderDialog();

    expect(
      await screen.findByText("لا توجد مواعيد لهذا العميل"),
    ).toBeTruthy();
    expect(
      await screen.findByText("لا توجد فواتير لهذا العميل"),
    ).toBeTruthy();
  });

  it("does not fetch section data in archive mode", () => {
    renderDialog({ archived: true });

    expect(
      screen.queryByRole("region", { name: "آخر المواعيد" }),
    ).toBeNull();
    expect(api.get).not.toHaveBeenCalled();
  });

  it("does not fetch or need a query client while closed", () => {
    renderDialog({ open: false, withProvider: false });

    expect(api.get).not.toHaveBeenCalled();
  });
});

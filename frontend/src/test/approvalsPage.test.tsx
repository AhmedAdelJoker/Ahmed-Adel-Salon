import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import "@/i18n";

/**
 * The approvals center is a queue that talks to four endpoints with
 * different payloads. These tests pin the parts that broke when each queue
 * hand-rolled its own table: rows render from the response, the tab badge
 * reads the server total, search narrows what is on screen, and a decision
 * posts to the queue's own endpoint.
 */

// The page awaits the queue fetch before painting rows; under a parallel
// Vitest run the default 1s find* timeout is too tight.
configure({ asyncUtilTimeout: 5000 });

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, role: "owner", full_name: "Owner" } }),
}));

const mockGet = vi.fn();
const mockPost = vi.fn();

vi.mock("@/services/api", () => ({
  default: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
  },
}));

const adjustment = (id: number, invoiceNo: string, amount: string) => ({
  id,
  status: "pending",
  created_at: "2026-12-01T10:00:00",
  invoice_no: invoiceNo,
  request_type: "discount",
  requested_values: { new_value: amount },
  requested_by_name: "Cashier",
  reason: "customer discount",
});

const discount = (id: number, invoiceNo: string, amount: string) => ({
  id,
  status: "pending",
  created_at: "2026-12-02T10:00:00",
  invoice_no: invoiceNo,
  requested_discount_amount: amount,
  requested_by_name: "Cashier",
  reason: "customer discount",
});

const renderPage = async (initialEntries: string[] = ["/approvals"]) => {
  const { default: ApprovalsPage } = await import("@/pages/owner/ApprovalsPage");
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <ApprovalsPage />
    </MemoryRouter>,
  );
};

describe("approvals center", () => {
  beforeEach(() => {
    vi.resetModules();
    mockGet.mockReset();
    mockPost.mockReset();
    mockGet.mockImplementation((url: string, config?: { params?: Record<string, unknown> }) => {
      const params = config?.params ?? {};
      if (url === "/approvals/summary") {
        return Promise.resolve({
          data: {
            adjustments: 2,
            expenses: 0,
            payroll: 0,
            expenseEdits: 0,
            discounts: 1,
            total: 3,
          },
        });
      }
      if (url === "/saved-views") {
        return Promise.resolve({
          data: [
            {
              id: 3,
              kind: "approvals",
              name: "Old expenses",
              payload: { tab: "expenses", q: "INV-9", sort: "newest", overdue: true },
            },
          ],
        });
      }
      if (url === "/approvals/discounts/7") {
        return Promise.resolve({
          data: {
            kind: "discounts",
            id: 7,
            payload: discount(7, "INV-2001", "15"),
            timeline: [
              {
                id: 1,
                action: "approve",
                from_status: "pending",
                to_status: "approved",
                actor_name: "Owner",
                note: "ok",
                created_at: "2026-12-02T11:00:00",
              },
            ],
          },
        });
      }
      if (url === "/approvals") {
        const kind = params.kind;
        if (kind === "adjustments") {
          const all = [adjustment(1, "INV-1001", "50"), adjustment(2, "INV-1002", "80")];
          const needle = String(params.q || "").toLowerCase();
          const rows = needle
            ? all.filter((row) => JSON.stringify(row).toLowerCase().includes(needle))
            : all;
          return Promise.resolve({
            data: { items: rows.map((row) => ({ kind, id: row.id, payload: row })), total: rows.length },
          });
        }
        if (kind === "discounts") {
          const row = discount(7, "INV-2001", "15");
          return Promise.resolve({
            data: { items: [{ kind, id: row.id, payload: row }], total: 1 },
          });
        }
        return Promise.resolve({ data: { items: [], total: 0 } });
      }
      return Promise.resolve({ data: [], headers: { "x-total-count": "0" } });
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders rows from the queue response and the server total on the tab", async () => {
    await renderPage();

    expect(await screen.findByText("فاتورة #INV-1001")).toBeInTheDocument();
    expect(screen.getByText("فاتورة #INV-1002")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /تعديلات الفواتير/ })).toHaveTextContent("2");
  });

  it("narrows the visible rows with search", async () => {
    await renderPage();
    await screen.findByText("فاتورة #INV-1001");

    fireEvent.change(screen.getByRole("searchbox", { name: "البحث في طابور الموافقات" }), {
      target: { value: "INV-1002" },
    });

    // The query is debounced and answered by the server, not filtered here.
    await waitFor(() =>
      expect(screen.queryByText("فاتورة #INV-1001")).not.toBeInTheDocument(),
    );
    expect(screen.getByText("فاتورة #INV-1002")).toBeInTheDocument();
  });

  it("applies a saved view's filters", async () => {
    await renderPage();
    await screen.findByText("فاتورة #INV-1001");

    fireEvent.change(await screen.findByRole("combobox", { name: "عروض محفوظة" }), {
      target: { value: "3" },
    });

    await waitFor(() =>
      expect(screen.getByRole("searchbox", { name: "البحث في طابور الموافقات" })).toHaveValue(
        "INV-9",
      ),
    );
    await waitFor(() =>
      expect(screen.getByRole("tab", { name: /^المصروفات/ })).toHaveAttribute(
        "data-state",
        "active",
      ),
    );
  });

  it("renders the discount queue from ?tab=discounts", async () => {
    await renderPage(["/approvals?tab=discounts"]);

    expect(await screen.findByText("فاتورة #INV-2001")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /اعتمادات الخصم/ })).toHaveTextContent("1");
  });

  it("shows the decision timeline in the details drawer", async () => {
    await renderPage(["/approvals?tab=discounts"]);
    await screen.findByText("فاتورة #INV-2001");

    fireEvent.click(screen.getByRole("button", { name: "فتح تفاصيل الطلب" }));

    expect(await screen.findByText("مسار الطلب")).toBeInTheDocument();
    expect(await screen.findByText("Owner")).toBeInTheDocument();
    expect(screen.getByText("ok")).toBeInTheDocument();
  });

  it("posts a discount decision with the discount payload", async () => {
    mockPost.mockResolvedValue({ data: {} });
    await renderPage(["/approvals?tab=discounts"]);
    await screen.findByText("فاتورة #INV-2001");

    fireEvent.click(screen.getAllByRole("button", { name: "اعتماد" })[0]);
    fireEvent.click(await screen.findByRole("button", { name: "تأكيد الاعتماد" }));

    await waitFor(() =>
      expect(mockPost).toHaveBeenCalledWith("/discount-approvals/7/approve", {
        decision_note: undefined,
      }),
    );
  });

  it("posts an approval to the adjustment endpoint", async () => {
    mockPost.mockResolvedValue({ data: {} });
    await renderPage();
    await screen.findByText("فاتورة #INV-1001");

    fireEvent.click(screen.getAllByRole("button", { name: "اعتماد" })[0]);
    fireEvent.click(await screen.findByRole("button", { name: "تأكيد الاعتماد" }));

    await waitFor(() =>
      expect(mockPost).toHaveBeenCalledWith("/invoice-adjustment-requests/1/approve", {
        manager_note: undefined,
      }),
    );
  });
});

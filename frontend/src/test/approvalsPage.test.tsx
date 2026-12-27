import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router-dom";
import "@/i18n";
import ApprovalsPage from "@/pages/owner/ApprovalsPage";

/**
 * The approvals center is a queue that talks to four endpoints with
 * different payloads. These tests pin the parts that broke when each queue
 * hand-rolled its own table: rows render from the response, the tab badge
 * reads the server total, search narrows what is on screen, and a decision
 * posts to the queue's own endpoint.
 */

// Must stay BELOW the global 10s testTimeout: a find*/waitFor that outlives
// its test gets aborted mid-flight -- after cleanup has already run -- which
// leaks the half-mounted page into the next test (two queue-filter groups in
// the document). 5s is generous for fully-mocked responses on a loaded
// runner, and a stuck assertion then fails as a readable "unable to find"
// error instead of a timeout.
configure({ asyncUtilTimeout: 5000 });

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, role: "owner", full_name: "Owner" } }),
}));

// vi.hoisted: the page is imported statically, so the api mock factory runs
// at import time -- the fns must exist before any import evaluates.
const { mockGet, mockPost } = vi.hoisted(() => ({
  mockGet: vi.fn(),
  mockPost: vi.fn(),
}));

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

// Static import on purpose. The previous vi.resetModules() + dynamic import
// re-evaluated the whole page graph (page, feature barrel, UI components,
// lucide icons) before every test; on a loaded parallel runner that pushed
// the first test past the global 10s timeout, and the aborted test's late
// render leaked a second ApprovalsPage into the document. Nothing in the
// graph keeps mutable module state, so one evaluation per file is enough --
// each test still gets fresh component state from render().
const renderPage = (initialEntries: string[] = ["/approvals"]) =>
  render(
    <MemoryRouter initialEntries={initialEntries}>
      <ApprovalsPage />
    </MemoryRouter>,
  );

// Drives the URL from inside the router: the page must follow ?tab changes
// that happen after mount (back/forward, notification deep links), not only
// the landing value (APPR-14).
function UrlDriver() {
  const navigate = useNavigate();
  return (
    <>
      <button type="button" onClick={() => navigate("/approvals?tab=discounts")}>
        goto-discounts
      </button>
      <button type="button" onClick={() => navigate(-1)}>
        goto-back
      </button>
    </>
  );
}

describe("approvals center", () => {
  beforeEach(() => {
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
            {
              id: 4,
              kind: "approvals",
              name: "Legacy numeric query",
              // The generic store does not type payloads: old views can hold
              // a number where the page expects text.
              payload: { tab: "adjustments", q: 123, sort: "bogus" },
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

  it("renders rows from the queue response and the server total on the queue filter", async () => {
    const { container } = renderPage();
    const page = within(container);

    expect(await page.findByText("فاتورة #INV-1001")).toBeInTheDocument();
    expect(page.getByText("فاتورة #INV-1002")).toBeInTheDocument();
    // The badge count lands from a separate summary request; wait for it
    // instead of assuming it committed in the same paint as the rows.
    await waitFor(() =>
      expect(page.getByRole("button", { name: /تعديلات الفواتير/ })).toHaveTextContent("2"),
    );
  });

  it("exposes the queue index as pressed filter buttons with no dangling aria-controls", async () => {
    const { container } = renderPage();
    const page = within(container);
    await page.findByText("فاتورة #INV-1001");

    // The queues narrow one shared table; they are not a tablist and must
    // not advertise tabpanels that do not exist.
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();

    // Scoped to this render's container: the accessible name is only unique
    // per page instance, so a stray second mount elsewhere in the document
    // (a leaked container from an aborted run) must not fail this test.
    const group = page.getByRole("group", { name: "تصفية حسب الطابور" });
    const adjustments = page.getByRole("button", { name: /^تعديلات الفواتير/ });
    expect(group).toContainElement(adjustments);
    expect(adjustments).toHaveAttribute("aria-pressed", "true");
    expect(page.getByRole("button", { name: /^المصروفات/ })).toHaveAttribute(
      "aria-pressed",
      "false",
    );

    // Whatever still declares aria-controls must point at an element that
    // exists -- the invariant axe's aria-valid-attr-value checks.
    for (const element of document.querySelectorAll("[aria-controls]")) {
      const ids = (element.getAttribute("aria-controls") || "").split(/\s+/).filter(Boolean);
      for (const id of ids) {
        expect(document.getElementById(id), `${element.tagName} -> #${id}`).not.toBeNull();
      }
    }
  });

  it("narrows the visible rows with search", async () => {
    const { container } = renderPage();
    const page = within(container);
    await page.findByText("فاتورة #INV-1001");

    fireEvent.change(page.getByPlaceholderText("بحث برقم الطلب أو الفاتورة…"), {
      target: { value: "INV-1002" },
    });

    // The query is debounced and answered by the server, not filtered here.
    await waitFor(() =>
      expect(page.queryByText("فاتورة #INV-1001")).not.toBeInTheDocument(),
    );
    expect(page.getByText("فاتورة #INV-1002")).toBeInTheDocument();
  });

  it("applies a saved view's filters", async () => {
    const { container } = renderPage();
    const page = within(container);
    await page.findByText("فاتورة #INV-1001");

    fireEvent.change(await page.findByRole("combobox", { name: "عروض محفوظة" }), {
      target: { value: "3" },
    });

    await waitFor(() =>
      expect(page.getByPlaceholderText("بحث برقم الطلب أو الفاتورة…")).toHaveValue(
        "INV-9",
      ),
    );
    await waitFor(() =>
      expect(page.getByRole("button", { name: /^المصروفات/ })).toHaveAttribute(
        "aria-pressed",
        "true",
      ),
    );
  });

  it("normalizes a saved view whose q is not a string instead of crashing", async () => {
    const { container } = renderPage();
    const page = within(container);
    await page.findByText("فاتورة #INV-1001");

    fireEvent.change(await page.findByRole("combobox", { name: "عروض محفوظة" }), {
      target: { value: "4" },
    });

    await waitFor(() =>
      expect(page.getByPlaceholderText("بحث برقم الطلب أو الفاتورة…")).toHaveValue(
        "123",
      ),
    );
  });

  it("leaves Enter to the focused button instead of opening the active row", async () => {
    const { container } = renderPage();
    const page = within(container);
    await page.findByText("فاتورة #INV-1001");

    const approve = page.getAllByRole("button", { name: "اعتماد" })[0];
    approve.focus();

    // fireEvent returns false when a handler cancelled the event; the page's
    // global Enter shortcut must not steal activation from the button.
    const notCancelled = fireEvent.keyDown(approve, { key: "Enter" });

    expect(notCancelled).toBe(true);
    expect(screen.queryByText("مسار الطلب")).not.toBeInTheDocument();
  });

  it("renders the discount queue from ?tab=discounts", async () => {
    const { container } = renderPage(["/approvals?tab=discounts"]);
    const page = within(container);

    expect(await page.findByText("فاتورة #INV-2001")).toBeInTheDocument();
    await waitFor(() =>
      expect(page.getByRole("button", { name: /اعتمادات الخصم/ })).toHaveTextContent("1"),
    );
  });

  it("shows the decision timeline in the details drawer", async () => {
    const { container } = renderPage(["/approvals?tab=discounts"]);
    await within(container).findByText("فاتورة #INV-2001");

    fireEvent.click(
      within(container).getByRole("button", { name: "فتح تفاصيل الطلب" }),
    );

    // The drawer is a Radix portal to document.body: its content stays
    // document-scoped.
    expect(await screen.findByText("مسار الطلب")).toBeInTheDocument();
    expect(await screen.findByText("Owner")).toBeInTheDocument();
    expect(screen.getByText("ok")).toBeInTheDocument();
  });

  it("posts a discount decision with the discount payload", async () => {
    mockPost.mockResolvedValue({ data: {} });
    const { container } = renderPage(["/approvals?tab=discounts"]);
    await within(container).findByText("فاتورة #INV-2001");

    fireEvent.click(within(container).getAllByRole("button", { name: "اعتماد" })[0]);
    // The decision dialog is a Radix portal to document.body.
    fireEvent.click(await screen.findByRole("button", { name: "تأكيد الاعتماد" }));

    await waitFor(() =>
      expect(mockPost).toHaveBeenCalledWith("/discount-approvals/7/approve", {
        decision_note: undefined,
      }),
    );
  });

  it("posts an approval to the adjustment endpoint", async () => {
    mockPost.mockResolvedValue({ data: {} });
    const { container } = renderPage();
    await within(container).findByText("فاتورة #INV-1001");

    fireEvent.click(within(container).getAllByRole("button", { name: "اعتماد" })[0]);
    // The decision dialog is a Radix portal to document.body.
    fireEvent.click(await screen.findByRole("button", { name: "تأكيد الاعتماد" }));

    await waitFor(() =>
      expect(mockPost).toHaveBeenCalledWith("/invoice-adjustment-requests/1/approve", {
        manager_note: undefined,
      }),
    );
  });

  it("drops a page-scoped selection when the page changes", async () => {
    // APPR-12: the counter and the bulk action must always describe the same
    // set -- a selection carried to page 2 used to say "1 selected" while the
    // action only saw rows of the new page.
    mockGet.mockImplementation((url: string, config?: { params?: Record<string, unknown> }) => {
      if (url === "/approvals/summary") {
        return Promise.resolve({
          data: {
            adjustments: 21,
            expenses: 0,
            payroll: 0,
            expenseEdits: 0,
            discounts: 0,
            total: 21,
            overdue: {},
            oldest: {},
          },
        });
      }
      if (url === "/saved-views") return Promise.resolve({ data: [] });
      if (url === "/approvals") {
        const page = Number(config?.params?.page ?? 1);
        const row =
          page === 1 ? adjustment(1, "INV-1001", "50") : adjustment(21, "INV-1021", "70");
        return Promise.resolve({
          data: { items: [{ kind: "adjustments", id: row.id, payload: row }], total: 21 },
        });
      }
      return Promise.resolve({ data: [] });
    });

    const { container } = renderPage();
    const page = within(container);
    await page.findByText("فاتورة #INV-1001");

    fireEvent.click(page.getByRole("checkbox", { name: "تحديد الطلب #1" }));
    expect(await page.findByText("1 محدد")).toBeInTheDocument();

    fireEvent.click(page.getByRole("button", { name: "التالي" }));

    await page.findByText("فاتورة #INV-1021");
    await waitFor(() => expect(page.queryByText("1 محدد")).not.toBeInTheDocument());
  });

  it("keeps the last good page when a refresh fails", async () => {
    // APPR-13: a failed background refresh is an error banner, not an empty
    // queue and not a reset of the badge.
    const { container } = renderPage();
    const page = within(container);
    await page.findByText("فاتورة #INV-1001");

    mockGet.mockImplementation((url: string) => {
      if (url === "/approvals") return Promise.reject(new Error("offline"));
      if (url === "/approvals/summary") {
        return Promise.resolve({
          data: { adjustments: 2, total: 2, overdue: {}, oldest: {} },
        });
      }
      return Promise.resolve({ data: [] });
    });

    fireEvent.click(page.getByRole("button", { name: "تحديث" }));

    expect(await page.findByRole("alert")).toHaveTextContent("تعذّر تحميل طابور الموافقات");
    expect(page.getByText("فاتورة #INV-1001")).toBeInTheDocument();
  });

  it("follows ?tab changes after mount (back/forward)", async () => {
    // APPR-14: the URL is the source of truth, not just the landing value.
    const { container } = render(
      <MemoryRouter initialEntries={["/approvals"]}>
        <ApprovalsPage />
        <UrlDriver />
      </MemoryRouter>,
    );
    const page = within(container);
    await page.findByText("فاتورة #INV-1001");

    fireEvent.click(page.getByRole("button", { name: "goto-discounts" }));
    expect(await page.findByText("فاتورة #INV-2001")).toBeInTheDocument();
    await waitFor(() =>
      expect(page.getByRole("button", { name: /^اعتمادات الخصم/ })).toHaveAttribute(
        "aria-pressed",
        "true",
      ),
    );

    fireEvent.click(page.getByRole("button", { name: "goto-back" }));
    await waitFor(() =>
      expect(page.getByRole("button", { name: /^تعديلات الفواتير/ })).toHaveAttribute(
        "aria-pressed",
        "true",
      ),
    );
  });

  it("exports the visible page as CSV and prints", async () => {
    // APPR-19: the export/print labels already existed; the buttons are the
    // missing half.
    const createObjectURL = vi.fn(() => "blob:approvals");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    const anchorClick = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    const print = vi.spyOn(window, "print").mockImplementation(() => {});

    const { container } = renderPage();
    const page = within(container);
    await page.findByText("فاتورة #INV-1001");

    fireEvent.click(page.getByRole("button", { name: "تصدير CSV" }));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(anchorClick).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:approvals");

    fireEvent.click(page.getByRole("button", { name: "طباعة" }));
    expect(print).toHaveBeenCalledTimes(1);

    // defineProperty is not undone by restoreAllMocks.
    delete (URL as unknown as Record<string, unknown>).createObjectURL;
    delete (URL as unknown as Record<string, unknown>).revokeObjectURL;
  });
});

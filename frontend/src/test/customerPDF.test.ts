import { describe, expect, it, vi } from "vitest";
import { exportCustomerPDF } from "@/lib/export/customerPDF";

/**
 * The customer profile PDF.
 *
 * The sheet is assembled as HTML strings and written into a real document, so
 * every value that reaches it has to be escaped: a customer named
 * `<img src=x onerror=...>` must reach the paper as text, not markup.
 *
 * The test asserts the payload that would be written, because that string
 * is the document -- same trick as the bulk-actions print test.
 */

/** Runs the export against a fake print window and returns the written HTML. */
function captureWrittenHtml(run: () => void): string {
  const write = vi.fn();
  const fakeWindow = {
    document: { open: vi.fn(), write, close: vi.fn() },
    focus: vi.fn(),
    print: vi.fn(),
    onload: null,
  };
  const openSpy = vi
    .spyOn(window, "open")
    .mockReturnValue(fakeWindow as unknown as Window);
  try {
    run();
  } finally {
    openSpy.mockRestore();
  }
  return String(write.mock.calls[0]?.[0] ?? "");
}

const CUSTOMER = {
  first_name: "<img src=x onerror=alert(1)>",
  last_name: "<script>alert(2)</script>",
  phone: "<svg onload=alert(3)>",
  second_phone: '"><b>boom</b>',
  email: "<b>mail</b>",
  created_at: "2026-12-20T09:00:00",
};

const APPOINTMENTS = [
  {
    appointment_date: "2026-12-20",
    appointment_time: "10:30:00",
    service_name_snapshot: "<i>cut</i>",
    barber_name: "<b>karim</b>",
    status: "COMPLETED",
    total_estimated_price: 250,
  },
  {
    appointment_date: "2026-12-22",
    appointment_time: "12:00:00",
    service_name_snapshot: "<u>beard</u>",
    barber_name: "<b>sami</b>",
    status: "<img src=y onerror=alert(4)>",
    total_price: 150,
  },
];

const INVOICES = [
  {
    id: 7,
    invoice_no: "<i>inv-7</i>",
    created_at: "2026-12-18T09:00:00",
    total_amount: 300,
  },
];

const STATS = {
  totalSpend: 1200,
  visits: 4,
  points: 30,
  totalPaid: 900,
  avgSpend: 300,
  noShowRate: 10,
};

const TIER = { label: "<b>tier</b>", color: "text-amber-500" };

const SALON = "<img src=z onerror=alert(5)>";

describe("exportCustomerPDF", () => {
  it("escapes the customer, salon, service and barber names written into the document", () => {
    const html = captureWrittenHtml(() =>
      exportCustomerPDF({
        customer: CUSTOMER,
        appointments: APPOINTMENTS,
        invoices: INVOICES,
        stats: STATS,
        tierInfo: TIER,
        salonName: SALON,
      }),
    );

    // The payloads reach the document in their escaped form.
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(html).toContain("&lt;script&gt;alert(2)&lt;/script&gt;");
    expect(html).toContain("&lt;svg onload=alert(3)&gt;");
    expect(html).toContain("&lt;i&gt;cut&lt;/i&gt;");
    expect(html).toContain("&lt;b&gt;karim&lt;/b&gt;");
    expect(html).toContain("&lt;img src=y onerror=alert(4)&gt;");
    expect(html).toContain("&lt;i&gt;inv-7&lt;/i&gt;");
    expect(html).toContain("&lt;b&gt;tier&lt;/b&gt;");
    expect(html).toContain("&lt;img src=z onerror=alert(5)&gt;");

    // ...and never as raw markup.
    expect(html).not.toContain("<img src=x onerror=alert(1)>");
    expect(html).not.toContain("<script>alert(2)</script>");
    expect(html).not.toContain("<svg onload=alert(3)>");
    expect(html).not.toContain("<i>cut</i>");
    expect(html).not.toContain("<b>karim</b>");
    expect(html).not.toContain("<img src=y onerror=alert(4)>");
    expect(html).not.toContain("<i>inv-7</i>");
    expect(html).not.toContain("<b>tier</b>");
    expect(html).not.toContain("<img src=z onerror=alert(5)>");

    // The written document carries no executable element for any of them:
    // the payload is text on the paper, not a node in the document.
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(doc.querySelectorAll("img")).toHaveLength(0);
    expect(doc.querySelectorAll("script")).toHaveLength(0);
    expect(doc.querySelectorAll("svg")).toHaveLength(0);
    expect(doc.body.textContent).toContain("<img src=x onerror=alert(1)>");
    expect(doc.body.textContent).toContain("<b>karim</b>");
    expect(doc.body.textContent).toContain("<i>cut</i>");
    expect(doc.body.textContent).toContain("<img src=z onerror=alert(5)>");

    // The title carries the name as text too.
    expect(doc.title).toContain("<img src=x onerror=alert(1)>");
  });

  it("prints the same rows, the same totals and the same layout", () => {
    const html = captureWrittenHtml(() =>
      exportCustomerPDF({
        customer: CUSTOMER,
        appointments: APPOINTMENTS,
        invoices: INVOICES,
        stats: STATS,
        tierInfo: TIER,
        salonName: SALON,
      }),
    );

    const doc = new DOMParser().parseFromString(html, "text/html");

    // One row per appointment, one row per invoice.
    expect(doc.querySelectorAll("tbody tr")).toHaveLength(
      APPOINTMENTS.length + INVOICES.length,
    );
    // The stats grid keeps its six cards.
    expect(doc.querySelectorAll(".stat-card")).toHaveLength(6);
    // The header keeps the salon name and the tier badge.
    expect(doc.querySelectorAll(".header h1")).toHaveLength(1);
    expect(doc.querySelectorAll(".customer-name .badge")).toHaveLength(1);
    // The three contact lines are still there.
    expect(doc.querySelectorAll(".meta-item")).toHaveLength(4);

    // The money is unchanged: 1,200 EGP for the lifetime spend, and the
    // per-row amounts are still the formatted amounts.
    expect(doc.querySelector(".stats-grid .stat-value")?.textContent).toContain(
      "1,200",
    );
    expect(doc.body.textContent).toContain("250");
    expect(doc.body.textContent).toContain("300");
  });
});

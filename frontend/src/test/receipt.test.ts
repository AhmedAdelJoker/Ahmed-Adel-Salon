import { describe, expect, it, vi } from "vitest";

/**
 * The QR writer is stubbed: the point of the test is the HTML the receipt
 * writes, not the PNG the library produces.
 */
vi.mock("qrcode", () => ({
  default: {
    toDataURL: vi
      .fn()
      .mockResolvedValue("data:image/png;base64,iVBORw0KGgoAAAANSUhEUg=="),
  },
}));

import { printThermalReceipt } from "@/lib/print/receipt";

/**
 * The thermal receipt.
 *
 * The receipt is assembled as HTML strings and written into a real document,
 * so every value that reaches it has to be escaped -- the same rule the
 * bulk-actions print sheet follows, and now the same shared helper.
 */

/** Runs the printer against a fake print window and returns the written HTML. */
function captureWrittenHtml(run: () => Promise<void>): Promise<string> {
  const write = vi.fn();
  const fakeWindow = {
    document: { open: vi.fn(), write, close: vi.fn() },
    close: vi.fn(),
  };
  const openSpy = vi
    .spyOn(window, "open")
    .mockReturnValue(fakeWindow as unknown as Window);
  return run().finally(() => {
    openSpy.mockRestore();
  }).then(() => String(write.mock.calls[0]?.[0] ?? ""));
}

const INVOICE = {
  invoice_no: "<img src=x onerror=alert(1)>",
  customer_name: "<script>alert(2)</script>",
  created_at: "2026-12-27T10:00:00",
  payment_method: "cash",
  items: [
    {
      service_name: "<b>cut</b>",
      quantity: 2,
      total_price: 200,
      barber_name: "<i>karim</i>",
    },
  ],
  subtotal_amount: 170,
  tax_amount: 10,
  tax_rate: 5,
  total_amount: 180,
};

const SETTINGS = {
  salon_name: "<b>shop</b>",
  shop_phone: "<b>phone</b>",
  shop_whatsapp: "<b>wa</b>",
  address: "<b>address</b>",
  logo_url: 'x" onerror="alert(3)',
  receipt_footer: "<b>footer</b>",
};

describe("printThermalReceipt", () => {
  it("escapes the invoice, customer, item and shop values written into the document", async () => {
    const html = await captureWrittenHtml(() => printThermalReceipt(INVOICE, SETTINGS));

    // The payloads reach the document in their escaped form.
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(html).toContain("&lt;script&gt;alert(2)&lt;/script&gt;");
    expect(html).toContain("&lt;b&gt;cut&lt;/b&gt;");
    expect(html).toContain("&lt;i&gt;karim&lt;/i&gt;");
    expect(html).toContain("&lt;b&gt;shop&lt;/b&gt;");
    expect(html).toContain("&lt;b&gt;phone&lt;/b&gt;");
    expect(html).toContain("&lt;b&gt;address&lt;/b&gt;");
    expect(html).toContain("&lt;b&gt;footer&lt;/b&gt;");
    // The logo's first letter is the fallback monogram, and "<" is markup.
    expect(html).toContain("&lt;");

    // ...and never as raw markup.
    expect(html).not.toContain("<img src=x onerror=alert(1)>");
    expect(html).not.toContain("<script>alert(2)</script>");
    expect(html).not.toContain("<b>cut</b>");
    expect(html).not.toContain("<i>karim</i>");
    expect(html).not.toContain("<b>shop</b>");
    expect(html).not.toContain("<b>footer</b>");

    const doc = new DOMParser().parseFromString(html, "text/html");

    // The invoice number is text in the title, not an element.
    expect(doc.title).toContain("<img src=x onerror=alert(1)>");
    expect(doc.body.textContent).toContain("<script>alert(2)</script>");
    expect(doc.body.textContent).toContain("<b>cut</b>");
    expect(doc.body.textContent).toContain("<i>karim</i>");
    expect(doc.body.textContent).toContain("<b>shop</b>");
    expect(doc.body.textContent).toContain("<b>footer</b>");

    // The logo cannot break out of its own attribute: the escaped quote
    // stays inside the src value and adds no event handler.
    const logo = doc.querySelector("img.logo");
    expect(logo).not.toBeNull();
    expect(logo?.getAttribute("onerror")).toBeNull();
    expect(logo?.getAttribute("src")).toBe('x" onerror="alert(3)');
    expect(doc.querySelectorAll("[onerror]")).toHaveLength(0);
  });

  it("prints the same rows, the same totals and the same layout", async () => {
    const html = await captureWrittenHtml(() => printThermalReceipt(INVOICE, SETTINGS));
    const doc = new DOMParser().parseFromString(html, "text/html");

    // One row per line item.
    expect(doc.querySelectorAll("tbody tr")).toHaveLength(1);
    // The logo and the QR code are both still on the paper.
    expect(doc.querySelectorAll("img")).toHaveLength(2);
    // The print script that closes the window is still there.
    expect(doc.querySelectorAll("script")).toHaveLength(1);
    // The grand total row is still the last one.
    expect(doc.querySelectorAll(".grand-total")).toHaveLength(1);

    // The money is unchanged.
    expect(doc.querySelector(".grand-total")?.textContent).toContain("180");
    expect(doc.querySelector(".item-total")?.textContent).toContain("200");
    expect(doc.querySelector(".item-qty")?.textContent).toContain("2");
  });
});

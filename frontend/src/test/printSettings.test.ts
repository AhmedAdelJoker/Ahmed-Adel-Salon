import { beforeEach, describe, expect, it, vi } from "vitest";
import "@/i18n";

vi.mock("qrcode", () => ({
  default: { toDataURL: vi.fn().mockResolvedValue("data:image/png;base64,AAAA") },
}));

import i18n from "@/i18n";
import { printThermalReceipt } from "@/lib/print/receipt";

const invoice = {
  invoice_id: 42,
  created_at: new Date("2026-11-29T12:00:00Z").toISOString(),
  total_amount: 110,
  tax_amount: 10,
  tax_rate: 10,
  customer_name: "Customer",
  payment_method: "cash",
};

async function renderReceipt(settings: Record<string, unknown>): Promise<string> {
  let html = "";
  const printWindow = {
    document: {
      open: vi.fn(),
      write: (value: string) => {
        html = value;
      },
      close: vi.fn(),
    },
  };
  const openSpy = vi.spyOn(window, "open").mockReturnValue(printWindow as unknown as Window);
  try {
    await printThermalReceipt(invoice, {
      salon_name: "Salon",
      logo_url: "/logo.png",
      ...settings,
    });
  } finally {
    openSpy.mockRestore();
  }
  return html;
}

describe("persisted receipt print preferences", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("keeps the original 80mm layout when no preference was saved", async () => {
    const html = await renderReceipt({});
    expect(html).toContain("size: 80mm auto");
    expect(html).toContain("width: 72mm");
    expect(html).toContain('class="logo"');
    expect(html).toContain(i18n.t("pos:receipt.tax"));
  });

  it("applies 58mm paper and hides the logo and tax line", async () => {
    const html = await renderReceipt({
      printSettings: { paperWidth: 58, showLogo: false, showTax: false },
    });
    expect(html).toContain("size: 58mm auto");
    expect(html).toContain("width: 50mm");
    expect(html).not.toContain('class="logo"');
    expect(html).not.toContain(i18n.t("pos:receipt.tax"));
  });
});

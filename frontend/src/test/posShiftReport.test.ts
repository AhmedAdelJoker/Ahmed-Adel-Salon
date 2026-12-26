import { afterEach, describe, expect, it, vi } from "vitest";
import type { TranslateFn } from "@/i18n";

vi.mock("@/lib/print/thermal", () => ({
  printReceiptNative: vi.fn(),
}));

vi.mock("react-hot-toast", () => {
  const toast = Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
  });
  return { toast };
});

import { printReceiptNative } from "@/lib/print/thermal";
import { toast } from "react-hot-toast";
import { printShiftReport } from "@/features/pos/shiftReport";

const t = ((key: string, opts?: Record<string, unknown>) =>
  opts && "name" in opts ? `${key}:${String(opts.name)}` : key) as unknown as TranslateFn;

function fakePrintWindow() {
  const written: string[] = [];
  return {
    written,
    win: {
      document: {
        write: (html: string) => written.push(html),
        close: vi.fn(),
      },
      focus: vi.fn(),
      print: vi.fn(),
      close: vi.fn(),
    },
  };
}

describe("printShiftReport fallback (POS-14)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("escapes database values and ships no inline script", async () => {
    vi.mocked(printReceiptNative).mockRejectedValueOnce(new Error("no printer"));
    const { written, win } = fakePrintWindow();
    vi.spyOn(window, "open").mockReturnValue(win as never);

    await printShiftReport(
      {
        shift: { id: 7, opening_cash: 100 },
        stats: { cashier_name: '<img src=x onerror="alert(1)">' },
      },
      { t, locale: "ar-EG", businessSettings: {} },
    );

    const html = written.join("");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<script");
    expect(html).toContain("&lt;img");
    // Printing is driven by the opener, not by script inside the document.
    expect(win.print).toHaveBeenCalledTimes(1);
  });

  it("reports a blocked popup instead of throwing", async () => {
    vi.mocked(printReceiptNative).mockRejectedValueOnce(new Error("no printer"));
    vi.spyOn(window, "open").mockReturnValue(null);

    await expect(
      printShiftReport(
        { shift: { id: 7 }, stats: { cashier_name: "Sara" } },
        { t, locale: "ar-EG", businessSettings: {} },
      ),
    ).resolves.toBeUndefined();

    expect(toast.error).toHaveBeenCalled();
  });
});

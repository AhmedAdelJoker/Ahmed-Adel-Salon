import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@/i18n";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import i18n from "@/i18n";
import api from "@/services/api";
import { useInvoiceArchive } from "@/features/invoice-archive";
import type { ArchiveMonth } from "@/features/invoice-archive";

/**
 * invoice-archive PDF/print report: the exported A4-landscape document must
 * follow the UI language — Arabic renders the historical RTL doc verbatim,
 * English renders an LTR twin carrying the same data. The pdf.* strings are
 * staged in AUDIT_V3.1_HR_INVENTORY/i18n_staging/pdf.{ar,en}.json until the
 * parallel merge lands them in owner.json; injecting the same values here
 * keeps these tests meaningful before and after the merge (addResourceBundle
 * with deep=true merges; identical values are a no-op once the keys exist).
 */
const STAGED_PDF_KEYS = {
  ar: {
    invoiceArchive: {
      pdfTitle: "تقرير أرشيف الفواتير",
      pdfMonthsNote: "{{count}} شهر في التقرير — كل الأرقام تستثني المسودات",
      pdfGeneratedAt: "تم الإنشاء: {{date}}",
      pdfCardTotalSales: "إجمالي المبيعات",
      pdfCardFinalInvoices: "الفواتير النهائية",
      pdfCardLockedMonths: "الأشهر المقفلة",
      pdfColMonth: "الشهر",
      pdfColStatus: "الحالة",
      pdfColInvoices: "الفواتير",
      pdfColDrafts: "مسودات",
      pdfColChange: "التغير",
      pdfFooterNote:
        "تقرير آلي من نظام إدارة الصالون. «مقفل» تعني قفل الشهر فلا تعديل على فواتيره، و«ملغاة» تعني فاتورة أُلغيت منفردة. استخدم خيار «حفظ كـ PDF» من نافذة الطباعة.",
    },
  },
  en: {
    invoiceArchive: {
      pdfTitle: "Invoice archive report",
      pdfMonthsNote: "{{count}} months in this report — all figures exclude drafts",
      pdfGeneratedAt: "Generated: {{date}}",
      pdfCardTotalSales: "Total sales",
      pdfCardFinalInvoices: "Final invoices",
      pdfCardLockedMonths: "Locked months",
      pdfColMonth: "Month",
      pdfColStatus: "Status",
      pdfColInvoices: "Invoices",
      pdfColDrafts: "Drafts",
      pdfColChange: "Change",
      pdfFooterNote:
        "Automated report from the salon management system. “Locked” means the month is closed so its invoices cannot be edited, and “voided” means a single invoice was canceled. Use the “Save as PDF” option from the print dialog.",
    },
  },
};
i18n.addResourceBundle("ar", "owner", STAGED_PDF_KEYS.ar, true, true);
i18n.addResourceBundle("en", "owner", STAGED_PDF_KEYS.en, true, true);

const toastSuccess = vi.hoisted(() => vi.fn());
const toastError = vi.hoisted(() => vi.fn());

vi.mock("react-hot-toast", () => {
  const toast = Object.assign(() => undefined, {
    success: toastSuccess,
    error: toastError,
    loading: vi.fn(() => "1"),
    dismiss: vi.fn(),
  });
  return { toast, default: toast };
});

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ user: { role: "owner", username: "owner1" } }),
}));

function month(overrides: Partial<ArchiveMonth> = {}): ArchiveMonth {
  return {
    key: "2026-08",
    label: "August 2026",
    label_ar: "أغسطس 2026",
    year: 2026,
    month: 8,
    invoice_count: 4,
    draft_count: 2,
    voided_count: 1,
    total_amount: "1364.00",
    paid_count: 4,
    is_locked: false,
    locked_at: null,
    reopen_deadline: null,
    reopen_allowed: false,
    status: "partial",
    change_percent: 12.5,
    ...overrides,
  };
}

/** Two months: one partial (with a voided invoice + drafts) and one locked. */
const ARCHIVE_MONTHS: ArchiveMonth[] = [
  month(),
  month({
    key: "2026-07",
    label: "July 2026",
    label_ar: "يوليو 2026",
    year: 2026,
    month: 7,
    invoice_count: 3,
    draft_count: 0,
    voided_count: 0,
    total_amount: "900.00",
    paid_count: 3,
    is_locked: true,
    status: "locked",
    change_percent: -5.2,
  }),
];

function mockApi(months: ArchiveMonth[] = ARCHIVE_MONTHS) {
  api.get = vi.fn(
    async (url: string) => {
      if (url === "/invoices/archive/monthly") return { data: months };
      throw new Error(`unexpected api.get call: ${url}`);
    },
    // The axios `get` signature is heavily generic; the mock only needs the
    // (url) shape this feature's export path touches.
  ) as unknown as typeof api.get;
}

function makeFakeWindow() {
  return {
    document: { open: vi.fn(), write: vi.fn(), close: vi.fn() },
    focus: vi.fn(),
    print: vi.fn(),
    close: vi.fn(),
    onafterprint: null as null | (() => void),
  };
}

/**
 * Renders the real hook, switches the UI language, runs handleExportPDF, and
 * captures the HTML written into the (mocked) print popup.
 */
async function exportReport(lang: "ar" | "en") {
  await i18n.changeLanguage(lang);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const { result } = renderHook(() => useInvoiceArchive(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });
  await waitFor(() => expect(result.current.months.length).toBe(2));
  const fakeWindow = makeFakeWindow();
  const openSpy = vi
    .spyOn(window, "open")
    .mockReturnValue(fakeWindow as unknown as Window);
  act(() => {
    result.current.handleExportPDF();
  });
  const html = String(fakeWindow.document.write.mock.calls[0]?.[0] ?? "");
  return { html, fakeWindow, openSpy };
}

describe("invoice archive PDF export", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockApi();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders the Arabic RTL report with Arabic month names and numbers", async () => {
    const { html } = await exportReport("ar");

    expect(html).toContain('dir="rtl"');
    expect(html).toContain("تقرير أرشيف الفواتير");
    expect(html).toContain("الشهر");
    expect(html).toContain("أغسطس 2026");
    expect(html).toContain("2,264");
    expect(html).toContain("1 / 2");
    expect(html).toContain("+12.5%");
    expect(html).toContain("جزئي");
    expect(html).toContain("مقفل");
    // No raw i18n keys leak into the document (pre-merge guard).
    expect(html).not.toContain("invoiceArchive.pdf");
  });

  it("renders the English LTR report with English month names and no Arabic", async () => {
    const { html } = await exportReport("en");

    expect(html).toContain('dir="ltr"');
    expect(html).toContain("Invoice archive");
    expect(html).toContain("Month");
    expect(html).toContain("Status");
    expect(html).toContain("August 2026");
    expect(html).toContain("July 2026");
    expect(html).toContain("2,264");
    expect(html).toContain("1 / 2");
    expect(html).toContain("+12.5%");
    expect(html).toContain("Partial");
    expect(html).toContain("Locked");
    expect(html).toContain("EGP");
    // The ج.m label is Arabic-only; the EN doc must not contain any Arabic.
    expect(html).not.toMatch(/[؀-ۿ]/);
    expect(html).not.toContain("invoiceArchive.pdf");
  });

  it("exports the same data in both languages", async () => {
    const ar = await exportReport("ar");
    const en = await exportReport("en");

    for (const needle of [
      "2,264",
      "1 / 2",
      "+12.5%",
      "-5.2%",
      "2026-08",
      "2026-07",
    ]) {
      expect(ar.html).toContain(needle);
      expect(en.html).toContain(needle);
    }
  });

  it("opens the same print window in Arabic", async () => {
    const { openSpy } = await exportReport("ar");
    expect(openSpy).toHaveBeenCalledWith(
      "",
      "archive_report",
      "width=1180,height=820",
    );
  });

  it("opens the same print window in English", async () => {
    const { openSpy } = await exportReport("en");
    expect(openSpy).toHaveBeenCalledWith(
      "",
      "archive_report",
      "width=1180,height=820",
    );
  });

  it("keeps the print flow: focus, auto-print, and close on afterprint", async () => {
    const { fakeWindow } = await exportReport("ar");

    expect(fakeWindow.document.open).toHaveBeenCalled();
    expect(fakeWindow.document.write).toHaveBeenCalled();
    expect(fakeWindow.document.close).toHaveBeenCalled();
    expect(fakeWindow.focus).toHaveBeenCalled();
    await waitFor(() => expect(fakeWindow.print).toHaveBeenCalled(), {
      timeout: 1000,
    });
    fakeWindow.onafterprint?.();
    expect(fakeWindow.close).toHaveBeenCalled();
  });

  it("does not open a window when there is nothing to print", async () => {
    mockApi([]);
    await i18n.changeLanguage("ar");
    const openSpy = vi.spyOn(window, "open");
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const { result } = renderHook(() => useInvoiceArchive(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      ),
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => {
      result.current.handleExportPDF();
    });
    expect(openSpy).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalledWith(
      i18n.t("owner:invoiceArchive.noMonthsToPrint"),
    );
  });
});
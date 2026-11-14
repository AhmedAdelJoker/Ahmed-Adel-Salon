import { describe, it, expect } from "vitest";
import { buildArchivePrintHtml } from "@/features/inventory-archive/print";
import type { InventoryLog } from "@/features/inventory-archive/types";

const LABELS = {
  title: "حركة المخزون - سجل التدقيق",
  issuedMeta: (date: string, filter: string) =>
    `تم الإصدار ${date} - الفلتر: ${filter}`,
  filterAll: "كل الحركات",
  movementNo: (id: number) => `حركة رقم ${id}`,
  colMovement: "الحركة",
  colDate: "التاريخ",
  colType: "نوع الحركة",
  colProduct: "الصنف",
  colChange: "التغيير",
  colBalance: "الرصيد",
  colUser: "بواسطة",
  colNote: "ملاحظات",
  net: "صافي التغيير",
  adds: "توريدات",
  removes: "منصرفات",
  adjusts: "تعديلات",
  totals: "الإجمالي",
  signatureName: "اسم المراجع",
  signatureLine: "التوقيع",
  system: "النظام",
  user: (id: number) => `مستخدم #${id}`,
  typeAdd: "توريد / إضافة",
  typeRemove: "صرف / سحب",
  typeAdjust: "تعديل مخزون",
};

const sampleLog: InventoryLog = {
  id: 42,
  product_id: 7,
  type: "remove",
  change_amount: -10,
  note: "استخدام في خدمة 'صبغة شعر' - فاتورة <INV-1>",
  created_at: "2026-11-02T17:43:16",
  created_by_user_id: 1,
  created_by_name: "احمد عادل",
  product_name: "كريم حلاقة",
  product_category: "حلاقة",
  product_unit: "g",
  stock_before: 2000,
  stock_after: 1990,
};

describe("buildArchivePrintHtml", () => {
  const html = buildArchivePrintHtml({
    logs: [sampleLog],
    summary: { total: 1, adds: 0, removes: 1, net: -10 },
    filterLabel: "صرف / سحب",
    locale: "ar",
    direction: "rtl",
    labels: LABELS,
    issuedAt: "14/11/2026",
  });

  it("embeds one row per log with the movement number", () => {
    expect(html).toContain("حركة رقم 42");
    expect(html).toContain("كريم حلاقة");
  });

  it("escapes user-controlled content", () => {
    expect(html).not.toContain("<INV-1>");
    expect(html).toContain("&lt;INV-1&gt;");
    // The note title quotes inside the attr would be dangerous too.
    expect(html).not.toContain('onclick=');
  });

  it("carries the applied filter and totals", () => {
    expect(html).toContain("الفلتر: صرف / سحب");
    expect(html).toContain("الإجمالي");
    expect(html).toContain("-10");
  });

  it("renders the signature block", () => {
    expect(html).toContain("اسم المراجع");
    expect(html).toContain("التوقيع");
  });

  it("shows stock before and after balances", () => {
    expect(html).toContain("2,000");
    expect(html).toContain("1,990");
  });
});

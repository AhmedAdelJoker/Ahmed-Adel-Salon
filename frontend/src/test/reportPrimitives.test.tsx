import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { Wallet } from "lucide-react";

import { MetricCard } from "@/components/shared/MetricCard";
import { ReportShell } from "@/components/shared/ReportShell";

/**
 * The Phase‑2 unified primitives: one KPI tile and one report frame for
 * every owner report surface. These tests pin the semantics the scattered
 * local tiles had already agreed on (dash for "not computable", LTR money
 * runs, hiding chrome from print) so the unification cannot quietly
 * regress them.
 */
describe("MetricCard", () => {
  it("renders label, value and hint", () => {
    render(
      <MetricCard
        label="الإيرادات"
        value="1,250.00"
        hint="اليوم"
        icon={Wallet}
        tone="success"
      />,
    );
    expect(screen.getByText("الإيرادات")).toBeInTheDocument();
    expect(screen.getByText("1,250.00")).toBeInTheDocument();
    expect(screen.getByText("اليوم")).toBeInTheDocument();
  });

  it("renders an em dash for an uncomputable (null) value, never a zero", () => {
    render(<MetricCard label="الصافي" value={null} hint="غير متاح" />);
    expect(screen.getByText("—")).toBeInTheDocument();
    expect(screen.queryByText("0")).not.toBeInTheDocument();
  });

  it("exposes the definition to assistive tech and keeps the sparkline decorative", () => {
    const { container } = render(
      <MetricCard
        label="العمولات"
        value="300"
        definition="مجموع عمولات البنود في الفترة"
        sparkline={[1, 3, 2, 5]}
      />,
    );
    expect(
      screen.getByText("مجموع عمولات البنود في الفترة"),
    ).toBeInTheDocument();
    const spark = container.querySelector('[aria-hidden="true"]');
    expect(spark).not.toBeNull();
  });

  it("renders the delta pill and a skeleton while loading", () => {
    const { rerender } = render(
      <MetricCard label="المبيعات" value="100" delta={<span>+12.5%</span>} />,
    );
    expect(screen.getByText("+12.5%")).toBeInTheDocument();

    rerender(<MetricCard label="المبيعات" value="100" loading />);
    expect(screen.queryByText("100")).not.toBeInTheDocument();
    expect(screen.queryByText("المبيعات")).not.toBeInTheDocument();
  });
});

describe("ReportShell", () => {
  it("renders title, subtitle, badge, actions, toolbar and children", () => {
    render(
      <ReportShell
        title="أرشيف الرواتب"
        subtitle="سجل مرتبات منتهي"
        badge={<span>42 سجل</span>}
        actions={<button type="button">تصدير</button>}
        toolbar={<div>فلاتر الفترة</div>}
      >
        <div>محتوى التقرير</div>
      </ReportShell>,
    );
    expect(
      screen.getByRole("heading", { name: "أرشيف الرواتب" }),
    ).toBeInTheDocument();
    expect(screen.getByText("سجل مرتبات منتهي")).toBeInTheDocument();
    expect(screen.getByText("42 سجل")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "تصدير" })).toBeInTheDocument();
    expect(screen.getByText("فلاتر الفترة")).toBeInTheDocument();
    expect(screen.getByText("محتوى التقرير")).toBeInTheDocument();
  });

  it("keeps the header printable by default and hides it on request", () => {
    const { rerender } = render(
      <ReportShell title="تقرير">
        <div>x</div>
      </ReportShell>,
    );
    const heading = screen.getByRole("heading", { name: "تقرير" });
    const headerDefault = heading.closest("header");
    expect(headerDefault?.className).not.toContain("print:hidden");

    rerender(
      <ReportShell title="تقرير" printHideHeader>
        <div>x</div>
      </ReportShell>,
    );
    const headerHidden = screen
      .getByRole("heading", { name: "تقرير" })
      .closest("header");
    expect(headerHidden?.className).toContain("print:hidden");
  });
});

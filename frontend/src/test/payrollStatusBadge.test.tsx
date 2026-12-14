import { describe, it, expect } from "vitest";
import "@/i18n";
import { render, screen } from "@testing-library/react";

import { PayrollStatusBadge } from "@/features/payroll";
import { PAYROLL_STATUS, statusIcon, statusLabelKey } from "@/features/payroll/payrollStatus";

describe("payroll status vocabulary", () => {
  it("gives every lifecycle status a label, a tint and a non-colour cue", () => {
    for (const status of ["draft", "calculated", "audited", "paid", "cancelled"]) {
      const config = PAYROLL_STATUS[status];
      expect(config, status).toBeTruthy();
      expect(config.labelKey).toBeTruthy();
      expect(config.dot).toMatch(/^bg-/);
      expect(config.icon, `${status} must carry an icon`).toBeTruthy();
      expect(statusIcon(status)).toBe(config.icon);
      expect(statusLabelKey(status)).toBe(config.labelKey);
    }
  });

  it("unifies the calculated tint (warning) the archive and table disagreed on", () => {
    expect(PAYROLL_STATUS.calculated.variant).toBe("warning");
    expect(PAYROLL_STATUS.calculated.dot).toBe("bg-warning");
    expect(PAYROLL_STATUS.audited.dot).toBe("bg-info");
  });

  it("falls back to the unknown label for stray values", () => {
    expect(statusLabelKey("weird")).toBe("unknownStatus");
    expect(statusIcon("weird")).toBeUndefined();
  });
});

describe("PayrollStatusBadge", () => {
  it("renders the translated label with a decorative icon beside it", () => {
    const { container } = render(<PayrollStatusBadge status="paid" />);
    expect(screen.getByText("تم الصرف")).toBeTruthy();
    // The icon is hidden from assistive tech; the text carries the meaning,
    // and the glyph keeps the status readable for colour-blind users.
    expect(container.querySelector("svg[aria-hidden='true']")).toBeTruthy();
  });

  it("keeps a surface's own wording when a label override is passed", () => {
    render(<PayrollStatusBadge status="cancelled" label="ملغي من الأرشيف" />);
    expect(screen.getByText("ملغي من الأرشيف")).toBeTruthy();
  });

  it("renders the light variant for gradient headers", () => {
    const { container } = render(<PayrollStatusBadge status="audited" light />);
    expect(screen.getByText("مدقق")).toBeTruthy();
    expect(container.firstElementChild?.className).toContain("border-white/25");
  });

  it("renders unknown statuses with the fallback icon instead of crashing", () => {
    const { container } = render(<PayrollStatusBadge status="mystery" />);
    expect(screen.getByText("mystery")).toBeTruthy();
    expect(container.querySelector("svg[aria-hidden='true']")).toBeTruthy();
  });
});

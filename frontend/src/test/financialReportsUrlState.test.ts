/**
 * Pins the financial reports URL behaviour before/after its migration to
 * the shared range codec: preset precedence, raw-date fallback, validation,
 * and the always-explicit writer.
 */
import { describe, it, expect } from "vitest";

import {
  readFinancialUrl,
  writeFinancialUrl,
} from "@/features/financial-reports/urlState";
import { presetRange } from "@/features/financial-reports/hooks/financialRange";

describe("financial reports URL codec", () => {
  it("lets a valid preset win over raw dates", () => {
    const state = readFinancialUrl(
      new URLSearchParams("preset=week&from=2026-01-01&to=2026-01-05"),
    );
    expect(state.preset).toBe("week");
    expect(state.range).toEqual(presetRange("week"));
  });

  it("keeps the month preset highlight when only raw dates are present", () => {
    const state = readFinancialUrl(new URLSearchParams("from=2026-02-01&to=2026-02-10"));
    expect(state.preset).toBe("month");
    expect(state.range).toEqual({ from: "2026-02-01", to: "2026-02-10" });
  });

  it("keeps a reversed range as written (the inputs guard it)", () => {
    const state = readFinancialUrl(new URLSearchParams("from=2026-02-10&to=2026-02-01"));
    expect(state.range).toEqual({ from: "2026-02-10", to: "2026-02-01" });
  });

  it("rejects calendar-invalid dates and falls back to the month preset", () => {
    const state = readFinancialUrl(
      new URLSearchParams("from=2026-13-99&to=2026-13-99"),
    );
    expect(state.range).toEqual(presetRange("month"));
    expect(state.preset).toBe("month");
  });

  it("rejects calendar-impossible dates (intentional hardening)", () => {
    // The old inline check used Date.parse, which V8 normalises
    // (2026-02-30 -> Mar 2) and kept verbatim; the codec requires a real
    // calendar day, so this now falls back to the month preset on purpose.
    const state = readFinancialUrl(new URLSearchParams("from=2026-02-30&to=2026-03-05"));
    expect(state.range).toEqual(presetRange("month"));
    expect(state.preset).toBe("month");
  });

  it("ignores an unknown tab and defaults to month/overview", () => {
    expect(readFinancialUrl(new URLSearchParams("tab=bogus"))).toEqual({
      range: presetRange("month"),
      preset: "month",
      tab: "overview",
    });
  });

  it("always writes tab/from/to/preset and preserves unrelated params", () => {
    const next = writeFinancialUrl(
      new URLSearchParams("compare=lastYear&drill=pay:cash"),
      { tab: "cashflow", range: { from: "2026-02-01", to: "2026-02-10" }, preset: "month" },
    );
    expect(next.get("tab")).toBe("cashflow");
    expect(next.get("from")).toBe("2026-02-01");
    expect(next.get("to")).toBe("2026-02-10");
    expect(next.get("preset")).toBe("month");
    expect(next.get("compare")).toBe("lastYear");
    expect(next.get("drill")).toBe("pay:cash");
  });
});

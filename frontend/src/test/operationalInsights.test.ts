import { describe, expect, it } from "vitest";

import {
  buildOperationalInsights,
  EMPTY_APPOINTMENTS,
  EMPTY_CASH,
  EMPTY_INVOICES,
  type OperationalInsightsInput,
} from "@/features/operational-reports";

/**
 * The insight rules are pure functions of the loaded payload: they must
 * fire on real deterioration, stay quiet on a healthy period, respect
 * failed sources, and never surface more than three cards.
 */
function base(overrides: Partial<OperationalInsightsInput> = {}): OperationalInsightsInput {
  return {
    cash: {
      ...EMPTY_CASH,
      income: 1000,
      expenses: 400,
      categories: [{ key: "rent", labelKey: "opRep.types.rent", value: 100 }],
    },
    invoices: {
      ...EMPTY_INVOICES,
      timeline: [{ date: "2026-12-01", label: "01/12", revenue: 500, count: 2 }],
    },
    appointments: {
      ...EMPTY_APPOINTMENTS,
      booked: 20,
      completed: 18,
      cancelled: 1,
      noShow: 1,
      completionPct: 90,
      cancelledPct: 5,
      noShowPct: 5,
    },
    deltas: { net: 10 },
    failures: { cash: false, invoices: false, appointments: false },
    ...overrides,
  };
}

describe("buildOperationalInsights", () => {
  it("stays quiet on a healthy period with no revenue to celebrate", () => {
    const input = base({
      invoices: { ...EMPTY_INVOICES, timeline: [{ date: "2026-12-01", label: "01/12", revenue: 0, count: 0 }] },
    });
    expect(buildOperationalInsights(input)).toEqual([]);
  });

  it("celebrates the best day and carries its drill-down date", () => {
    const insights = buildOperationalInsights(base());
    expect(insights).toHaveLength(1);
    expect(insights[0]?.key).toBe("best-day");
    expect(insights[0]?.tone).toBe("success");
    expect(insights[0]?.day).toBe("2026-12-01");
  });

  it("raises a danger card when net cash collapses vs the previous window", () => {
    const insights = buildOperationalInsights(base({ deltas: { net: -40 } }));
    expect(insights[0]?.key).toBe("net-drop");
    expect(insights[0]?.tone).toBe("danger");
    expect(insights[0]?.tab).toBe("ledger");
    expect(insights[0]?.params.pct).toBe("40.0");
  });

  it("prefers the cancellations card over the completion one", () => {
    const insights = buildOperationalInsights(
      base({
        appointments: {
          ...EMPTY_APPOINTMENTS,
          booked: 100,
          completed: 40,
          cancelled: 35,
          noShow: 25,
          completionPct: 40,
          cancelledPct: 12,
          noShowPct: 8,
        },
      }),
    );
    const keys = insights.map((i) => i.key);
    expect(keys).toContain("cancellations");
    expect(keys).not.toContain("completion");
  });

  it("falls back to the completion card when losses are small", () => {
    const insights = buildOperationalInsights(
      base({
        appointments: {
          ...EMPTY_APPOINTMENTS,
          booked: 20,
          completed: 10,
          cancelled: 1,
          noShow: 1,
          completionPct: 50,
          cancelledPct: 5,
          noShowPct: 5,
        },
      }),
    );
    expect(insights.map((i) => i.key)).toContain("completion");
  });

  it("flags expense concentration with the category label key attached", () => {
    const insights = buildOperationalInsights(
      base({
        cash: {
          ...EMPTY_CASH,
          income: 1000,
          expenses: 1000,
          categories: [{ key: "rent", labelKey: "opRep.types.rent", value: 450 }],
        },
      }),
    );
    const flagged = insights.find((i) => i.key === "expense-share");
    expect(flagged).toBeDefined();
    expect(flagged?.categoryLabelKey).toBe("opRep.types.rent");
    expect(flagged?.params.pct).toBe("45");
  });

  it("never guesses from a failed source", () => {
    const insights = buildOperationalInsights(
      base({
        deltas: { net: -90 },
        appointments: {
          ...EMPTY_APPOINTMENTS,
          booked: 100,
          cancelled: 90,
          cancelledPct: 90,
          noShowPct: 0,
        },
        failures: { cash: true, invoices: true, appointments: true },
      }),
    );
    expect(insights).toEqual([]);
  });

  it("caps the strip at three cards, warnings first", () => {
    const insights = buildOperationalInsights(
      base({
        deltas: { net: -50 },
        appointments: {
          ...EMPTY_APPOINTMENTS,
          booked: 100,
          cancelled: 30,
          noShow: 10,
          cancelledPct: 20,
          noShowPct: 10,
        },
        cash: {
          ...EMPTY_CASH,
          income: 1000,
          expenses: 1000,
          categories: [{ key: "rent", labelKey: "opRep.types.rent", value: 900 }],
        },
      }),
    );
    expect(insights.map((i) => i.key)).toEqual(["net-drop", "cancellations", "expense-share"]);
  });
});

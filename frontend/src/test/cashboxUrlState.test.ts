import { describe, expect, it } from "vitest";
import {
  hydrateCashboxUrl,
  serializeCashboxUrl,
  type CashboxUrlState,
} from "@/features/cashbox/utils/cashboxUrlState";

const baseState: CashboxUrlState = {
  tab: "ledger",
  scope: "current",
  year: 2026,
  month: 6,
  period: "month",
  startDate: "",
  endDate: "",
};

describe("serializeCashboxUrl", () => {
  it("writes the core keys onto the previous params", () => {
    const next = serializeCashboxUrl(new URLSearchParams(), baseState);
    expect(next.get("tab")).toBe("ledger");
    expect(next.get("scope")).toBe("current");
    expect(next.get("year")).toBe("2026");
    expect(next.get("month")).toBe("6");
    expect(next.get("period")).toBe("month");
    expect(next.has("from")).toBe(false);
    expect(next.has("to")).toBe(false);
  });

  it("writes from/to only for the custom preset", () => {
    const next = serializeCashboxUrl(new URLSearchParams(), {
      ...baseState,
      period: "custom",
      startDate: "2026-06-01",
      endDate: "2026-06-15",
    });
    expect(next.get("from")).toBe("2026-06-01");
    expect(next.get("to")).toBe("2026-06-15");
  });

  it("retains stale from/to outside the custom preset (pinned quirk)", () => {
    const previous = new URLSearchParams("period=custom&from=2026-06-01&to=2026-06-15");
    const next = serializeCashboxUrl(previous, baseState);
    expect(next.get("period")).toBe("month");
    // The writer never deletes: stale custom bounds survive a preset switch.
    expect(next.get("from")).toBe("2026-06-01");
    expect(next.get("to")).toBe("2026-06-15");
  });

  it("preserves unrelated params", () => {
    const next = serializeCashboxUrl(new URLSearchParams("utm=share"), baseState);
    expect(next.get("utm")).toBe("share");
  });
});

describe("hydrateCashboxUrl", () => {
  it("returns valid period and dates", () => {
    const hydrated = hydrateCashboxUrl(new URLSearchParams("period=custom&from=2026-06-01&to=2026-06-15"));
    expect(hydrated).toEqual({ period: "custom", from: "2026-06-01", to: "2026-06-15" });
  });

  it("ignores an unknown period", () => {
    expect(hydrateCashboxUrl(new URLSearchParams("period=bogus"))).toEqual({});
  });

  it("ignores malformed dates", () => {
    const hydrated = hydrateCashboxUrl(new URLSearchParams("period=month&from=2026/06/01&to=not-a-date"));
    expect(hydrated).toEqual({ period: "month" });
  });

  it("returns nothing for missing params", () => {
    expect(hydrateCashboxUrl(new URLSearchParams())).toEqual({});
  });
});

import { describe, expect, it, vi, afterEach } from "vitest";
import type { TrendPoint } from "@/types/reports";
import { parseDrillSpec } from "@/features/financial-reports/hooks/financialRange";
import {
  anomalySample,
  bucketTrends,
  detectAnomalies,
  downloadCsvFile,
  lastNMonthKeys,
  meanStd,
  medianOf,
  monthKeyOf,
  monthLabelAr,
  neutralizeCsvFormula,
  pctGrowth,
  selectTopDays,
} from "@/lib/money/financialAnalytics";

const point = (date: string, rev: number, exp: number): TrendPoint => ({
  name: date,
  date,
  label: date.slice(5),
  rev,
  exp,
  net: rev - exp,
});

describe("pctGrowth", () => {
  it("computes positive growth", () => {
    expect(pctGrowth(125, 100)).toBeCloseTo(25);
  });

  it("computes negative growth", () => {
    expect(pctGrowth(80, 100)).toBeCloseTo(-20);
  });

  it("returns null when baseline is zero or negative", () => {
    expect(pctGrowth(100, 0)).toBeNull();
    expect(pctGrowth(100, -50)).toBeNull();
  });

  it("returns null for non-finite inputs", () => {
    expect(pctGrowth(Number.NaN, 100)).toBeNull();
    expect(pctGrowth(100, Number.POSITIVE_INFINITY)).toBeNull();
  });
});

describe("meanStd", () => {
  it("returns zeros for empty input", () => {
    expect(meanStd([])).toEqual({ mean: 0, std: 0 });
  });

  it("computes mean and population std-dev", () => {
    const { mean, std } = meanStd([10, 20, 30]);
    expect(mean).toBeCloseTo(20);
    expect(std).toBeCloseTo(8.1649658, 4);
  });
});

describe("detectAnomalies", () => {
  const stable = (n: number, rev = 1000, exp = 400) =>
    Array.from({ length: n }, (_, i) =>
      point(`2026-09-${String(i + 1).padStart(2, "0")}`, rev, exp),
    );

  it("returns empty for short series", () => {
    expect(detectAnomalies([point("2026-09-01", 100, 50)])).toEqual([]);
  });

  it("refuses to judge a sparse sample even with an obvious spike", () => {
    // 10 points is below the 14-point floor: no flags, and the sample
    // helper says why — the page shows "insufficient data", not silence.
    const trends = stable(9);
    trends.push(point("2026-09-10", 20000, 400));
    expect(anomalySample(trends).sufficient).toBe(false);
    expect(detectAnomalies(trends)).toEqual([]);
  });

  it("requires enough revenue-active days, not just calendar points", () => {
    const trends = stable(14, 0, 0);
    trends[0] = point("2026-09-01", 5000, 100);
    expect(anomalySample(trends)).toMatchObject({ points: 14, activeDays: 1, sufficient: false });
  });

  it("returns empty for a stable series", () => {
    expect(detectAnomalies(stable(14))).toEqual([]);
  });

  it("flags a revenue spike", () => {
    const trends = stable(13);
    trends.push(point("2026-09-14", 20000, 400));
    const found = detectAnomalies(trends).filter((a) => a.kind === "rev_spike");
    expect(found).toHaveLength(1);
    expect(found[0].date).toBe("2026-09-14");
  });

  it("flags an expense spike via the 3x median rule", () => {
    const trends = stable(13, 1000, 100);
    trends.push(point("2026-09-14", 1000, 500));
    const found = detectAnomalies(trends).filter((a) => a.kind === "exp_spike");
    expect(found).toHaveLength(1);
    expect(found[0].severity).toBe("high");
  });

  it("flags a deep net drop on a trading day", () => {
    const trends = stable(13, 1000, 500);
    trends.push(point("2026-09-14", 100, 6000));
    const found = detectAnomalies(trends).filter((a) => a.kind === "net_drop");
    expect(found).toHaveLength(1);
    expect(found[0].date).toBe("2026-09-14");
  });

  it("caps results at 6 anomalies", () => {
    const trends = Array.from({ length: 30 }, (_, i) =>
      point(`2026-08-${String(i + 1).padStart(2, "0")}`, 1000, i % 2 === 0 ? 100 : 9000),
    );
    expect(detectAnomalies(trends).length).toBeLessThanOrEqual(6);
  });
});

describe("medianOf", () => {
  it("handles odd, even and empty inputs", () => {
    expect(medianOf([3, 1, 2])).toBe(2);
    expect(medianOf([4, 1, 3, 2])).toBe(2.5);
    expect(medianOf([])).toBe(0);
  });
});

describe("selectTopDays", () => {
  it("excludes zero-revenue days and sorts by net", () => {
    const trends = [
      point("2026-09-01", 0, 0),
      point("2026-09-02", 500, 400),
      point("2026-09-03", 900, 100),
      point("2026-09-04", 0, 50),
    ];
    expect(selectTopDays(trends).map((d) => d.date)).toEqual(["2026-09-03", "2026-09-02"]);
  });
});

describe("bucketTrends", () => {
  const days = (n: number, start = "2026-09-01") => {
    const out: TrendPoint[] = [];
    const d = new Date(`${start}T00:00:00`);
    const isoLocal = (x: Date) =>
      `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
    for (let i = 0; i < n; i += 1) {
      out.push(point(isoLocal(d), 100 + i, 10));
      d.setDate(d.getDate() + 1);
    }
    return out;
  };

  it("returns points untouched for day granularity", () => {
    const points = days(5);
    expect(bucketTrends(points, "day")).toBe(points);
  });

  it("chunks weeks from the window start with bucket flags and sums", () => {
    const points = days(15);
    const weeks = bucketTrends(points, "week");
    expect(weeks).toHaveLength(3);
    expect(weeks[0]).toMatchObject({ isBucket: true, date: points[0].date, rangeEnd: points[6].date });
    expect(weeks[0].rev).toBe(points.slice(0, 7).reduce((s, p) => s + p.rev, 0));
    // A leftover single day passes through unbucketed (it IS a day).
    expect(weeks[2].date).toBe(points[14].date);
    expect(weeks[2].isBucket).toBeFalsy();
    // Totals are preserved across bucketing.
    expect(weeks.reduce((s, p) => s + p.rev, 0)).toBe(points.reduce((s, p) => s + p.rev, 0));
  });

  it("groups by calendar month", () => {
    const points = [...days(2, "2026-09-29"), ...days(2, "2026-10-02")];
    const months = bucketTrends(points, "month");
    expect(months).toHaveLength(2);
    expect(months[0].date).toBe("2026-09-29");
    expect(months[1].date).toBe("2026-10-02");
    expect(months[1].rangeEnd).toBe("2026-10-03");
  });

  it("handles empty input", () => {
    expect(bucketTrends([], "week")).toEqual([]);
    expect(bucketTrends([], "month")).toEqual([]);
  });
});

describe("parseDrillSpec", () => {
  it("parses day, bucket range, payment and category specs", () => {
    expect(parseDrillSpec("day:2026-12-07")).toEqual({ kind: "day", date: "2026-12-07" });
    expect(parseDrillSpec("day:2026-12-07_2026-12-13")).toEqual({
      kind: "day",
      date: "2026-12-07",
      rangeEnd: "2026-12-13",
    });
    expect(parseDrillSpec("pay:cash")).toEqual({ kind: "payment", method: "cash" });
    expect(parseDrillSpec("cat:إيجار")).toEqual({ kind: "category", rawName: "إيجار" });
  });

  it("rejects malformed specs", () => {
    expect(parseDrillSpec(null)).toBeNull();
    expect(parseDrillSpec("")).toBeNull();
    expect(parseDrillSpec("day:07-12-2026")).toBeNull();
    expect(parseDrillSpec("day:")).toBeNull();
    expect(parseDrillSpec("unknown:x")).toBeNull();
    expect(parseDrillSpec("pay:")).toBeNull();
  });
});

describe("month helpers", () => {
  it("monthKeyOf extracts YYYY-MM", () => {
    expect(monthKeyOf("2026-09-14")).toBe("2026-09");
    expect(monthKeyOf("2026-09")).toBe("2026-09");
    expect(monthKeyOf("abc")).toBe("");
  });

  it("monthLabelAr renders Arabic month names", () => {
    expect(monthLabelAr("2026-09")).toBe("سبتمبر 2026");
    expect(monthLabelAr("2026-01")).toBe("يناير 2026");
    expect(monthLabelAr("invalid")).toBe("invalid");
  });

  it("lastNMonthKeys returns ascending keys ending this month", () => {
    const keys = lastNMonthKeys(3);
    expect(keys).toHaveLength(3);
    const now = new Date();
    const current = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    expect(keys[2]).toBe(current);
    expect([...keys].sort()).toEqual(keys);
  });
});

describe("downloadCsvFile", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("triggers a download with BOM + headers and .csv extension", async () => {
    const createObjectURL = vi.fn().mockReturnValue("blob:fake-url");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { createObjectURL, revokeObjectURL });

    const createdAnchors: HTMLAnchorElement[] = [];
    const realCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation(((tag: string, options?: ElementCreationOptions) => {
      const el = realCreateElement(tag, options);
      if (tag === "a") {
        const anchor = el as HTMLAnchorElement;
        vi.spyOn(anchor, "click").mockImplementation(() => undefined);
        createdAnchors.push(anchor);
      }
      return el;
    }) as typeof document.createElement);

    downloadCsvFile("day_detail_2026-09-14", ["التاريخ", "المبلغ"], [["2026-09-14", 1500]]);

    expect(createObjectURL).toHaveBeenCalledOnce();
    const blob = createObjectURL.mock.calls[0][0] as Blob;
    // BOM must be present in the raw bytes (TextDecoder strips it on .text())
    const bytes = new Uint8Array(await blob.arrayBuffer());
    expect([bytes[0], bytes[1], bytes[2]]).toEqual([0xef, 0xbb, 0xbf]);
    const text = await blob.text();
    expect(text).toContain("التاريخ,المبلغ");
    expect(text).toContain("2026-09-14,1500");
    expect(createdAnchors).toHaveLength(1);
    expect(createdAnchors[0].getAttribute("download")).toBe("day_detail_2026-09-14.csv");
    expect(createdAnchors[0].click).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:fake-url");
  });

  it("neutralises spreadsheet formula injection in text cells only", async () => {
    const createObjectURL = vi.fn().mockReturnValue("blob:fake-url-2");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { createObjectURL, revokeObjectURL });
    const realCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation(((tag: string, options?: ElementCreationOptions) => {
      const el = realCreateElement(tag, options);
      if (tag === "a") {
        vi.spyOn(el as HTMLAnchorElement, "click").mockImplementation(() => undefined);
      }
      return el;
    }) as typeof document.createElement);

    downloadCsvFile(
      "inj",
      ["الاسم", "المبلغ"],
      [["=SUM(A1:A9)", -5], ["  @cmd", 100], ["عادي", 42]],
    );

    const blob = createObjectURL.mock.calls[0][0] as Blob;
    const text = await blob.text();
    // Text cells that would run as formulas are forced to text mode...
    expect(text).toContain("'=SUM(A1:A9)");
    expect(text).toContain("'  @cmd");
    // ...while real numbers (including negatives) stay numeric.
    expect(text).toContain(",-5\n");
    expect(neutralizeCsvFormula("رقم عادي")).toBe("رقم عادي");
  });
});

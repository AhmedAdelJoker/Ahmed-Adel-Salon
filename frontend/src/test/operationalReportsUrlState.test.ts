import { describe, expect, it } from "vitest";

import {
  buildReportsPath,
  isDayKey,
  isOpTabId,
  readOperationalUrl,
  writeOperationalUrl,
} from "@/features/operational-reports/urlState";
import { presetRange } from "@/features/operational-reports/presets";

const params = (query: string) => new URLSearchParams(query);

/**
 * The reports hub keeps range/preset/tab in the URL so a refresh, a Back
 * press or a pasted link reopens the same report. These tests pin the
 * canonical form: defaults are omitted, explicit dates beat a preset, and
 * garbage is ignored instead of rendering an unexplained empty report.
 */
describe("operational reports URL state", () => {
  it("defaults to this week / overview on an empty URL", () => {
    const state = readOperationalUrl(params(""));
    expect(state.preset).toBe("week");
    expect(state.tab).toBe("overview");
    expect(state.range).toEqual(presetRange("week"));
  });

  it("reads a named preset and tab", () => {
    const state = readOperationalUrl(params("preset=month&tab=ledger"));
    expect(state.preset).toBe("month");
    expect(state.tab).toBe("ledger");
    expect(state.range).toEqual(presetRange("month"));
  });

  it("prefers explicit dates over a preset", () => {
    const state = readOperationalUrl(params("preset=month&from=2026-11-01&to=2026-11-14"));
    expect(state.preset).toBe("custom");
    expect(state.range).toEqual({ from: "2026-11-01", to: "2026-11-14" });
  });

  it("clamps a reversed range instead of producing an empty report", () => {
    const state = readOperationalUrl(params("from=2026-12-10&to=2026-12-01"));
    expect(state.range).toEqual({ from: "2026-12-01", to: "2026-12-10" });
  });

  it("ignores invalid tabs, presets and dates", () => {
    const state = readOperationalUrl(params("tab=hacked&preset=forever&from=bad&to=2026-12-01"));
    expect(state.tab).toBe("overview");
    expect(state.preset).toBe("week");
    expect(state.range).toEqual(presetRange("week"));
  });

  it("writes defaults as an empty URL", () => {
    const next = writeOperationalUrl(params(""), {
      range: presetRange("week"),
      preset: "week",
      tab: "overview",
    });
    expect(next.toString()).toBe("");
  });

  it("writes a preset without redundant dates", () => {
    const next = writeOperationalUrl(params("tab=ledger&from=2026-01-01&to=2026-01-31"), {
      range: presetRange("quarter"),
      preset: "quarter",
      tab: "ledger",
    });
    expect(next.get("preset")).toBe("quarter");
    expect(next.get("tab")).toBe("ledger");
    expect(next.get("from")).toBeNull();
    expect(next.get("to")).toBeNull();
  });

  it("writes explicit dates for a custom range and keeps the hub view", () => {
    const next = writeOperationalUrl(params("view=employees&preset=month"), {
      range: { from: "2026-12-01", to: "2026-12-07" },
      preset: "custom",
      tab: "performance",
    });
    expect(next.get("view")).toBe("employees");
    expect(next.get("preset")).toBeNull();
    expect(next.get("from")).toBe("2026-12-01");
    expect(next.get("to")).toBe("2026-12-07");
    expect(next.get("tab")).toBe("performance");
  });

  it("round-trips every state", () => {
    const state = { range: { from: "2026-12-01", to: "2026-12-12" }, preset: "custom" as const, tab: "operations" as const };
    const roundTripped = readOperationalUrl(writeOperationalUrl(params("view=daily"), state));
    expect(roundTripped.range).toEqual(state.range);
    expect(roundTripped.preset).toBe("custom");
    expect(roundTripped.tab).toBe("operations");
  });

  it("adopts and writes the customers tab", () => {
    const state = readOperationalUrl(params("tab=customers"));
    expect(state.tab).toBe("customers");
    expect(writeOperationalUrl(params(""), state).get("tab")).toBe("customers");
  });

  it("builds a preset change that preserves the tab", () => {
    const path = buildReportsPath(params("preset=month&tab=ledger"), {
      preset: "quarter",
      range: presetRange("quarter"),
    });
    expect(path).toContain("preset=quarter");
    expect(path).toContain("tab=ledger");
  });

  it("builds a tab change that exits the hub view", () => {
    const path = buildReportsPath(params("view=employees&preset=month"), { tab: "ledger" });
    expect(path).not.toContain("view=");
    expect(path).toContain("tab=ledger");
    expect(path).toContain("preset=month");
  });

  it("builds a view change that preserves range and tab", () => {
    const path = buildReportsPath(params("preset=month&tab=performance"), {}, "daily");
    expect(path).toContain("view=daily");
    expect(path).toContain("preset=month");
    expect(path).toContain("tab=performance");
  });

  it("guards saved-view application against malformed legacy values", () => {
    expect(isOpTabId("ledger")).toBe(true);
    expect(isOpTabId("customers")).toBe(true);
    expect(isOpTabId("hacked")).toBe(false);
    expect(isOpTabId(undefined)).toBe(false);
    expect(isOpTabId(42)).toBe(false);
    expect(isDayKey("2026-12-01")).toBe(true);
    expect(isDayKey("01/12/2026")).toBe(false);
    expect(isDayKey(null)).toBe(false);
  });
});

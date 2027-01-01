import { describe, expect, it } from "vitest";

import { escapeCsvCell } from "@/components/shared/DashboardKit";

/**
 * OWNER-28: exported dashboard CSVs must not carry spreadsheet formulas.
 * A value like `=HYPERLINK(...)` is executed by Excel/Sheets when the owner
 * opens the file, so every string cell is neutralised; numbers stay numbers.
 */
describe("escapeCsvCell", () => {
  it("leaves plain text and numbers alone", () => {
    expect(escapeCsvCell("أحمد علي")).toBe("أحمد علي");
    expect(escapeCsvCell(1250)).toBe("1250");
    expect(escapeCsvCell(null)).toBe("");
    expect(escapeCsvCell(undefined)).toBe("");
  });

  it("quotes delimiters, quotes and newlines", () => {
    expect(escapeCsvCell('a,b')).toBe('"a,b"');
    expect(escapeCsvCell('say "hi"')).toBe('"say ""hi"""');
    expect(escapeCsvCell("line1\nline2")).toBe('"line1\nline2"');
  });

  it("neutralises formula payloads in text cells", () => {
    expect(escapeCsvCell("=HYPERLINK(\"http://evil\",\"x\")")).toMatch(/^"'=/);
    expect(escapeCsvCell("+1+cmd")).toBe("'+1+cmd");
    expect(escapeCsvCell("-2+cmd")).toBe("'-2+cmd");
    expect(escapeCsvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(escapeCsvCell("\t=1+1")).toContain("'");
  });

  it("keeps negative numbers as numbers", () => {
    expect(escapeCsvCell(-150.5)).toBe("-150.5");
  });
});

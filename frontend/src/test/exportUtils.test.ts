import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The dead PDF/CSV export module.
 *
 * `lib/export/utils.ts` built a second HTML document by hand and wrote it
 * into a print window with no escaping at all -- the same defect class as the
 * three print modules that were fixed. It had no importer anywhere in the
 * repository (the only reference was the export barrel, which itself has no
 * importer), so it was deleted rather than maintained.
 *
 * This test is the guard against that decision quietly being undone: if
 * somebody re-adds the module, the second unescaped sink comes back with it.
 */

const SRC = join(__dirname, "..");
const EXPORT_DIR = join(SRC, "lib", "export");

describe("lib/export/utils", () => {
  it("is gone -- the second unescaped print sink was deleted, not maintained", () => {
    expect(existsSync(join(EXPORT_DIR, "utils.ts"))).toBe(false);
  });

  it("is not re-exported by the export barrel", () => {
    const barrel = readFileSync(join(EXPORT_DIR, "index.ts"), "utf8");
    expect(barrel).not.toContain("export/utils");
    expect(barrel).not.toContain("exportToPDF");
  });

  it("left no other module writing a document from raw interpolation", () => {
    // The remaining print writers in src/lib are the two that were fixed.
    const printWriters = ["print/receipt.ts", "export/customerPDF.ts"];
    for (const rel of printWriters) {
      const code = readFileSync(join(SRC, "lib", rel), "utf8");
      expect(code, `${rel} must escape what it writes`).toContain(
        'from "@/lib/print/a4"',
      );
    }
  });
});

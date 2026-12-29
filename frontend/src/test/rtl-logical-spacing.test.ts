import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
// The shared rule engine is a Node-side build tool that lives beside the audit
// script and the codemod, not app code, so it is reached by path rather than
// through the `@/` alias that `src/lib` provides for browser runtime modules.
// eslint-disable-next-line no-restricted-imports
import { scanSource, stripComments, walk, SRC_ROOT, PHYSICAL_RULES } from "../../scripts/rtl-logical.mjs";

/**
 * RTL guard.
 *
 * The product ships Arabic-first *and* English, so the same component has to
 * lay out correctly under `dir="rtl"` and `dir="ltr"`. Tailwind's physical
 * spacing utilities (`ml-*`, `pr-*`, `border-l-*`, `left-*`) resolve against a
 * fixed physical edge, so each one is a bug waiting for the moment a user
 * switches language: the margin lands on the wrong side and the layout mirrors
 * incorrectly while still looking plausible enough to ship.
 *
 * The logical forms (`ms-*`, `pe-*`, `border-s-*`) are emitted by Tailwind with
 * no extra configuration, so the migration is purely mechanical and this test
 * makes it irreversible.
 *
 * Symmetric utilities are excluded. `px-4`, `mx-auto` and `inset-x-0` apply to
 * both edges, so they are already direction-agnostic; including them would
 * triple the report and bury the real defects.
 *
 * The counting rules live in `scripts/rtl-logical.mjs`, which
 * `scripts/audit-rtl.mjs` imports as well, so the report and this guard quote
 * one number: the baseline below is also the audit's headline count. A prefix
 * alone does not make a physical utility — `border-line` is a colour token and
 * `left-to-right` is prose — so the shared engine requires a real width or
 * inset value before it counts anything.
 */

/**
 * The guarded vocabulary, owned by the shared engine so the audit and the
 * guard cannot drift apart.
 */
const GUARDED_UTILITIES = PHYSICAL_RULES.map((rule) => rule.prefix);

/**
 * Current outstanding count.
 *
 * Measured by running the shared engine over `frontend/src` — the same scan
 * `npm run audit:rtl` performs — and counting every occurrence of a guarded
 * utility:
 *
 *     cd frontend; node -e "import('./scripts/rtl-logical.mjs').then(m => console.log(m.scanSource().total))"
 *
 * The previous value, 145, was never reachable: the guard only counted 16
 * occurrences, 8 of which were this file's own vocabulary, so the test could
 * not fail no matter how much was broken. The number below is the honest
 * current count of the guarded set, including the absolute insets
 * (`left-*` / `right-*`) that used to sit outside the guard entirely.
 *
 * Lower this number as `scripts/codemod-logical-spacing.mjs --full` is applied
 * file by file. Raising it should never be necessary.
 */
const OUTSTANDING_BASELINE = 66;

describe("bidirectional layout", () => {
  it("does not reintroduce physical spacing utilities", () => {
    const report = scanSource(SRC_ROOT);
    const top = [...report.byFile.entries()]
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, 10)
      .map(([file, info]) => `${file} (${info.count})`);
    const first = report.findings
      .slice(0, 10)
      .map((f) => `${f.file}:${f.line} ${f.utility}`);

    expect(
      report.total,
      `found ${report.total} physical spacing utilities, baseline is ${OUTSTANDING_BASELINE}.\n` +
        `Guarded: ${GUARDED_UTILITIES.join(", ")}.\n` +
        `Use the logical forms: ml→ms, mr→me, pl→ps, pr→pe, left→start, right→end, ` +
        `border-l→border-s, border-r→border-e.\n` +
        `Outstanding, largest first:\n  ${top.join("\n  ")}\n` +
        `First occurrences:\n  ${first.join("\n  ")}`,
    ).toBeLessThanOrEqual(OUTSTANDING_BASELINE);
  });

  it("keeps the logical forms Tailwind actually emits", () => {
    // A typo like `margin-start-*` would typecheck as a plain string and
    // silently produce no styling. Assert the vocabulary we rely on is real.
    const logical = [
      "ms-",
      "me-",
      "ps-",
      "pe-",
      "border-s-",
      "border-e-",
      "start-",
      "end-",
    ];
    const known = new Set(
      logical.flatMap((p) => [p, p.replace(/-$/, "")]),
    );
    const unknown: string[] = [];

    for (const file of walk(SRC_ROOT)) {
      const rel = file.slice(SRC_ROOT.length + 1).replace(/\\/g, "/");
      const code = stripComments(readFileSync(file, "utf8"));
      for (const match of code.matchAll(
        /\b((?:[a-z-]+:)*)(margin|padding|border|inset|scroll-margin)-(inline|start|end)\b/g,
      )) {
        // Reconstruct the Tailwind spelling and confirm it is in the vocabulary.
        const spelling = match[2] === "margin" && match[3] === "inline" ? "" : match[3];
        const candidate = `${match[2] === "inset" ? "inset" : match[2]}-${spelling}`;
        if (!known.has(candidate) && !logical.some((l) => candidate.startsWith(l))) {
          unknown.push(`${rel}: ${candidate}`);
        }
      }
    }

    expect(unknown).toEqual([]);
  });
});

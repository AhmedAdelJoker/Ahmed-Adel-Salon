/**
 * Audits bidirectional (RTL/LTR) correctness in the class layer.
 *
 * The app ships Arabic-first with a real English locale, so every spacing and
 * inset utility that names a physical side is a latent bug: it will place a
 * margin or a border on the wrong edge the moment the locale flips. Tailwind
 * already emits logical variants (`ms-*`, `me-*`, `ps-*`, `pe-*`, `start-*`,
 * `end-*`, `border-s-*`, `border-e-*`); this reports the physical ones so they
 * can be migrated file by file.
 *
 * The counting rules live in `scripts/rtl-logical.mjs`, which the vitest guard
 * (`src/test/rtl-logical-spacing.test.ts`) imports too. The two have to quote
 * the same number — the guard's baseline is a promise about how many physical
 * utilities the code contains, and this report is the to-do list that says
 * which ones to migrate.
 *
 * A physical-side prefix is not enough to count. `border-l` matches the
 * semantic colour tokens `border-line`, `border-line/10` and `border-red-200`,
 * and `left-` matches the English phrase `left-to-right`; a physical utility
 * has to carry a real width or inset value (`border-l-2`, `left-0`) to count.
 * The report says how many candidates it examined and how many are real, so a
 * reader can tell the difference between a to-do list and a verdict.
 *
 * Usage:
 *   node scripts/audit-rtl.mjs              report, largest file first
 *   node scripts/audit-rtl.mjs --details    also list every occurrence as file:line
 */

import { scanSource, SRC_ROOT } from "./rtl-logical.mjs";

const DETAILS = process.argv.includes("--details");

const report = scanSource(SRC_ROOT);

const rows = [...report.byFile.entries()]
  .map(([file, info]) => ({ file, count: info.count, classes: info.classes }))
  .sort((a, b) => b.count - a.count);

const suppressedTotal = [...report.suppressed.values()].reduce((s, n) => s + n, 0);
const suppressedParts = [...report.suppressed.entries()]
  .sort((a, b) => b[1] - a[1])
  .map(([reason, n]) => `${n} ${reason}`)
  .join(", ");

console.log(`physical-direction utilities: ${report.total} across ${rows.length} file(s)`);
console.log(
  `examined ${report.candidates} physical-prefix candidate(s) — ` +
    `${report.total} physical, ${suppressedTotal} suppressed`,
);
if (suppressedParts) console.log(`suppressed: ${suppressedParts}`);
console.log(`scanned ${report.filesScanned} file(s), ${report.tokensExamined} class token(s)`);

const topSuppressed = [...report.suppressedTokens.entries()]
  .sort((a, b) => b[1] - a[1])
  .slice(0, 5)
  .map(([token, n]) => `${token} (${n})`)
  .join(", ");
if (topSuppressed) console.log(`largest suppressed: ${topSuppressed}`);

for (const row of rows.slice(0, 40)) {
  console.log(`  ${row.file}  (${row.count})`);
  console.log(`      ${row.classes.slice(0, 8).join(" ")}${row.classes.length > 8 ? " …" : ""}`);
}
if (rows.length > 40) console.log(`\n  … and ${rows.length - 40} more files`);

if (DETAILS) {
  console.log("\nevery occurrence (file:line, class):");
  for (const f of report.findings) {
    console.log(`  ${f.file}:${f.line}  ${f.utility}`);
  }
}

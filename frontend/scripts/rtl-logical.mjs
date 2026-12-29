/**
 * Shared RTL rule engine.
 *
 * `scripts/audit-rtl.mjs` (the report) and `src/test/rtl-logical-spacing.test.ts`
 * (the guard) have to agree on ONE number, otherwise one of them is lying: the
 * guard's baseline is a promise about how many physical-direction utilities the
 * code actually contains, and the audit is the to-do list that says which ones
 * to migrate. This module owns that number; both entry points import it.
 *
 * The conventions, stated once:
 *
 *   - Scope: every `.ts`/`.tsx` file under `frontend/src`, minus the guard's
 *     own vocabulary file. The root is derived from this module's own
 *     location, not from `process.cwd()`, so the audit and the guard always
 *     look at the same tree.
 *   - Candidates: whitespace-separated tokens inside string literals — the same
 *     scope `scripts/codemod-logical-spacing.mjs` rewrites — after comments
 *     are stripped, so a class quoted in prose is never counted as usage.
 *   - Counted: each *occurrence* of a physical-direction utility.
 *   - Physical: the utility matches a guarded prefix AND carries a real width
 *     or inset value. That suffix requirement is what separates `border-l-2`
 *     from the colour token `border-line/10`, and it is the discriminator the
 *     guard already used; it is reused here rather than reinvented.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The frontend root, derived from this module's own location.
 *
 * The module URL is converted with `fileURLToPath` rather than
 * `new URL("..", import.meta.url)`: Vite rewrites the latter when it
 * transforms a module for Vitest, and the rewritten URL no longer points at
 * the filesystem.
 */
const MODULE_DIR = dirname(fileURLToPath(import.meta.url));

export const FRONTEND_ROOT = dirname(MODULE_DIR);

/** The source tree both the audit and the guard scan. */
export const SRC_ROOT = join(FRONTEND_ROOT, "src");

/**
 * Files under `src/` that hold the guard's own vocabulary rather than product
 * code. The guard names the physical prefixes as string literals, so without
 * this it reports itself as a violation.
 */
export const GUARD_VOCABULARY_FILES = new Set(["test/rtl-logical-spacing.test.ts"]);

/**
 * The width/value suffix that turns a physical prefix into a real utility.
 *
 * `border-l`, `border-l-2` and `border-l-[3px]` are physical border sides;
 * `border-line` and `border-red-200` are colour tokens that merely start with
 * the same letters. The suffix is the only thing that separates them.
 */
const WIDTH_SUFFIX = /^-(?:\d|\[)/;

/**
 * Named inset values Tailwind emits for `left-*` / `right-*` that carry no
 * digit: `left-auto`, `right-full`, `left-px`.
 */
const NAMED_INSET_VALUE = /^-(?:auto|full|px)$/;

/**
 * The suffix of `utility` after `prefix`, with the separating dash included.
 *
 * The guarded prefixes are written two ways — `ml-` already ends in a dash,
 * `border-l` does not — so the suffix is normalised here and one suffix test
 * serves every rule.
 */
function suffixOf(utility, prefix) {
  const rest = utility.slice(prefix.length);
  return rest.startsWith("-") ? rest : `-${rest}`;
}

/**
 * The guarded utilities — asymmetric physical utilities that have a logical
 * twin (`ml-*` → `ms-*`, `left-*` → `start-*`, `border-l-*` → `border-s-*`).
 *
 * Symmetric utilities are deliberately excluded. `px-4`, `mx-auto` and
 * `inset-x-0` apply to both edges, so they behave identically in RTL and LTR;
 * listing them tripled the report and buried the real defects.
 */
export const PHYSICAL_RULES = [
  { prefix: "ml-", kind: "margin" },
  { prefix: "mr-", kind: "margin" },
  { prefix: "pl-", kind: "padding" },
  { prefix: "pr-", kind: "padding" },
  { prefix: "left-", kind: "inset" },
  { prefix: "right-", kind: "inset" },
  { prefix: "border-l", kind: "border-side" },
  { prefix: "border-r", kind: "border-side" },
  { prefix: "scroll-ml-", kind: "scroll-margin" },
  { prefix: "scroll-mr-", kind: "scroll-margin" },
];

/**
 * `border-l` / `border-r` are ambiguous as plain prefixes: `border-line` is a
 * semantic colour token, not border-left width. A real physical border side is
 * the bare utility or a width suffix (`border-l`, `border-l-2`,
 * `border-l-[3px]`).
 */
export function isPhysicalBorderSide(utility, prefix) {
  if (!utility.startsWith(prefix)) return false;
  if (utility.length === prefix.length) return true;
  return WIDTH_SUFFIX.test(suffixOf(utility, prefix));
}

/**
 * Absolute insets: `left-*` / `right-*` carrying a real inset value. The bare
 * prefix is not a utility, so — unlike a border side — there is no bare form.
 * The suffix test is the same width-suffix rule the border side uses.
 */
export function isPhysicalInset(utility, prefix) {
  if (!utility.startsWith(prefix)) return false;
  const suffix = suffixOf(utility, prefix);
  return WIDTH_SUFFIX.test(suffix) || NAMED_INSET_VALUE.test(suffix);
}

/**
 * Utilities where the physical direction is deliberate.
 *
 * `left-1/2` is the centring idiom: paired with a physical translate it is
 * already correct under both directions, because the offset and the
 * compensation cancel. Rewriting only the offset would break centring, so
 * these are migrated together with their translate, by hand.
 */
const INTENTIONAL = /(?:^|:)left-1\/2$/;

/** A variant that makes the physical side explicit on purpose. */
const DIRECTION_VARIANT = /^(?:rtl|ltr)$/;

/**
 * Classifies one class token.
 *
 * Returns `{ physical: true, rule, utility }` for a real physical-direction
 * utility, or `{ physical: false, reason }` for everything else. `reason` is
 * one of `direction-aware`, `intentional`, `colour-token`, `not-an-inset-value`
 * or `not-a-candidate`.
 */
export function classifyUtility(token) {
  const parts = token.split(":");
  const utility = parts[parts.length - 1];
  const variants = parts.slice(0, -1);

  // 1. Does the utility carry a physical-direction prefix at all?
  let rule = null;
  let valueOk = false;
  for (const candidate of PHYSICAL_RULES) {
    if (candidate.kind === "border-side") {
      if (!utility.startsWith(candidate.prefix)) continue;
      rule = candidate;
      valueOk = isPhysicalBorderSide(utility, candidate.prefix);
      break;
    }
    if (candidate.kind === "inset") {
      if (!utility.startsWith(candidate.prefix)) continue;
      rule = candidate;
      valueOk = isPhysicalInset(utility, candidate.prefix);
      break;
    }
    // margin / padding / scroll-margin: the prefix already carries the dash,
    // so any value behind it makes a real utility.
    if (utility.startsWith(candidate.prefix) && utility.length > candidate.prefix.length) {
      rule = candidate;
      valueOk = true;
      break;
    }
  }

  if (!rule) return { physical: false, reason: "not-a-candidate" };

  // 2. The prefix matched but the suffix says it is a colour token
  //    (`border-line`) or prose (`left-to-right`), not a physical utility.
  if (!valueOk) {
    return {
      physical: false,
      reason: rule.kind === "border-side" ? "colour-token" : "not-an-inset-value",
      rule,
    };
  }

  // 3. Exemptions apply only to something that would otherwise be physical.
  if (INTENTIONAL.test(utility)) {
    return { physical: false, reason: "intentional", rule };
  }
  if (variants.some((v) => DIRECTION_VARIANT.test(v))) {
    return { physical: false, reason: "direction-aware", rule };
  }

  return { physical: true, rule, utility };
}

/**
 * Removes comments, replacing their bodies with spaces so that every
 * character offset — and therefore every line number — stays aligned with the
 * original file.
 */
export function stripComments(code) {
  const blank = (m) => m.replace(/[^\n]/g, " ");
  return code
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/^\s*\/\/.*$/gm, blank)
    .replace(/(^|[^:])\/\/.*$/gm, (m, lead) => lead + m.slice(lead.length).replace(/[^\n]/g, " "));
}

/** Lists the `.ts` / `.tsx` files under `dir`. */
export function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "dist") continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(entry)) out.push(full);
  }
  return out;
}

const STRING_LITERAL = /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)/g;

/** Trims the punctuation that surrounds a class token inside a string. */
function trimToken(token) {
  return token.replace(/^["'`${}.,:;()]+/, "").replace(/["'`${}.,:;()]+$/, "");
}

/** Maps a character offset to a 1-based line number. */
function lineAt(lineStarts, offset) {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lineStarts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

/**
 * Scans the source tree and returns one number that both the audit and the
 * guard can quote.
 *
 * `total` is the number of physical-direction utility occurrences — the number
 * the guard's baseline tracks. `byFile` breaks it down per file, `findings`
 * gives the file:line of every occurrence, and `suppressed` explains what was
 * examined and thrown away so the report can show its work.
 */
export function scanSource(root = SRC_ROOT) {
  const files = walk(root);

  const lineStarts = [];
  const addLineStarts = (code) => {
    lineStarts.length = 0;
    lineStarts.push(0);
    for (let i = 0; i < code.length; i++) {
      if (code[i] === "\n") lineStarts.push(i + 1);
    }
  };

  let tokensExamined = 0;
  let candidates = 0;
  let total = 0;
  let filesScanned = 0;
  const byFile = new Map();
  const findings = [];
  const suppressed = new Map();
  const suppressedTokens = new Map();

  for (const file of files) {
    const rel = relative(root, file).replace(/\\/g, "/");
    if (GUARD_VOCABULARY_FILES.has(rel)) continue;
    filesScanned += 1;

    const original = readFileSync(file, "utf8");
    const code = stripComments(original);
    addLineStarts(code);

    let count = 0;
    const classes = new Set();

    for (const m of code.matchAll(STRING_LITERAL)) {
      const body = m[0].slice(1, -1);
      let offset = m.index + 1;
      for (const chunk of body.split(/(\s+)/)) {
        const start = offset;
        offset += chunk.length;
        const token = trimToken(chunk);
        if (!token) continue;
        tokensExamined += 1;

        const verdict = classifyUtility(token);
        if (verdict.reason === "not-a-candidate") continue;
        candidates += 1;
        if (verdict.physical) {
          count += 1;
          total += 1;
          classes.add(token);
          findings.push({ file: rel, line: lineAt(lineStarts, start), utility: token });
          continue;
        }
        suppressed.set(verdict.reason, (suppressed.get(verdict.reason) ?? 0) + 1);
        suppressedTokens.set(token, (suppressedTokens.get(token) ?? 0) + 1);
      }
    }

    if (count > 0) byFile.set(rel, { count, classes: [...classes].sort() });
  }

  return {
    filesScanned,
    tokensExamined,
    candidates,
    total,
    byFile,
    findings,
    suppressed,
    suppressedTokens,
  };
}

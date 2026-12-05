import { formatCurrency } from "@/lib/core/utils";

/**
 * One A4 print engine for the whole app.
 *
 * Eleven screens used to build their own printable sheet, and each copy
 * drifted: some printed the Arabic locale whatever the interface language was,
 * some dropped the currency symbol, and every one of them repeated the same
 * thirty lines of iframe dance. This module is the single place that decides
 * how a sheet looks, so a print fix applies everywhere at once.
 *
 * The sheet borrows the app's own token values at runtime, so the paper
 * follows the theme the owner is looking at and the source stays free of raw
 * colour literals.
 */

/** The theme values the sheet paints with, read from the live document. */
export interface PrintTheme {
  ink: string;
  muted: string;
  line: string;
  bg: string;
  soft: string;
  accent: string;
}

export type PrintDirection = "rtl" | "ltr";

/**
 * Escapes a value for the sheet.
 *
 * The sheet is assembled as HTML strings, so every value that reaches it has
 * to be escaped here -- a product named `<b>` must not become markup.
 */
export function escapeHtml(value: unknown): string {
  return String(value ?? "—")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Reads the theme values the sheet paints with.
 *
 * A token that is not defined falls back to a direction-neutral value instead
 * of an empty (invisible) colour, because a missing token on paper reads as a
 * blank line the owner cannot explain.
 */
export function readPrintTheme(): PrintTheme {
  const fallback: PrintTheme = {
    ink: "black",
    muted: "gray",
    line: "silver",
    bg: "transparent",
    soft: "transparent",
    accent: "black",
  };
  if (typeof window === "undefined") return fallback;
  const styles = window.getComputedStyle(document.documentElement);
  const read = (name: string, fallbackValue: string) => {
    const value = styles.getPropertyValue(name).trim();
    return value || fallbackValue;
  };
  return {
    ink: read("--content-primary", fallback.ink),
    muted: read("--content-secondary", fallback.muted),
    line: read("--line-default", fallback.line),
    bg: read("--surface-raised", fallback.bg),
    soft: read("--surface-sunken", fallback.soft),
    accent: read("--action-primary", fallback.accent),
  };
}

/**
 * Exposes the theme to the sheet's stylesheet.
 *
 * The names are runtime-injected, so they carry the `--print-` prefix: the
 * token gate exempts that prefix because these values exist only inside the
 * printed document, never in the app's own stylesheets.
 */
export function printThemeVars(): string {
  const theme = readPrintTheme();
  const vars: Record<string, string> = {
    "--print-ink": theme.ink,
    "--print-muted": theme.muted,
    "--print-line": theme.line,
    "--print-bg": theme.bg,
    "--print-soft": theme.soft,
    "--print-accent": theme.accent,
  };
  return Object.entries(vars)
    .map(([name, value]) => `${name}:${value}`)
    .join(";");
}

/**
 * The sheet's stylesheet.
 *
 * A4 portrait by default; a caller that needs landscape passes its own
 * `@page` rule through `extraCss`, which is appended after this block and
 * therefore wins.
 */
export function a4SheetCss(extraCss = ""): string {
  return `@page{size:A4 portrait;margin:12mm}
:root{${printThemeVars()}}
*{box-sizing:border-box}
body{font-family:"Cairo","Segoe UI",Tahoma,Arial,sans-serif;color:var(--print-ink);font-size:10px;margin:0}
h1{font-size:17px;margin:0 0 2px}
h2{font-size:12px;margin:14px 0 6px}
.brand{font-size:9px;letter-spacing:.3em;font-weight:900;color:var(--print-muted)}
.subtitle{font-size:11px;font-weight:700;color:var(--print-muted);margin:0 0 10px}
.meta{font-size:9px;color:var(--print-muted);margin:0 0 12px;padding-bottom:8px;border-bottom:1px solid var(--print-line)}
.stats{display:flex;gap:12px;margin-bottom:14px;flex-wrap:wrap}
.stat{flex:1;min-width:120px;border:1px solid var(--print-line);border-radius:6px;padding:6px 8px;background:var(--print-bg)}
.stat-label{font-size:8px;color:var(--print-muted)}
.stat-value{font-size:13px;font-weight:800;margin-top:2px}
table{width:100%;border-collapse:collapse;font-size:9px}
th,td{border:1px solid var(--print-line);padding:4px 6px;text-align:start}
th{background:var(--print-soft);font-size:8px;letter-spacing:.05em}
tfoot td{font-weight:800;background:var(--print-soft)}
.sig{display:flex;justify-content:space-between;gap:30px;margin-top:32px}
.sig-block{flex:1}
.sig-line{border-top:1px solid var(--print-ink);margin-top:26px;padding-top:4px;font-size:9px;color:var(--print-muted)}
.footer{margin-top:18px;padding-top:8px;border-top:1px solid var(--print-line);font-size:8px;color:var(--print-muted)}
${extraCss}`;
}

/** A sheet: what it says, and what it shows. */
export interface A4Sheet {
  /** The document title, printed as the heading. */
  title: string;
  /** A line above the title — the brand line, usually. */
  header?: string;
  /** A line between the title and the meta line — the salon name, usually. */
  subtitle?: string;
  /** The line under the title: period, filters, issue time. */
  meta?: string;
  /** The body: stats, tables, anything. */
  body: string;
  /** The interface language, so the paper matches the screen. */
  locale?: string;
  /** The reading direction of the interface. */
  direction?: PrintDirection;
  /** Extra rules appended after the shared stylesheet. */
  extraCss?: string;
  /** A closing line under the sheet. */
  footer?: string;
}

/**
 * Builds a standalone A4 document.
 *
 * The result is a complete HTML document: it carries its own stylesheet and
 * its own theme values, so it renders identically whether it is printed from
 * an iframe or opened on its own.
 */
export function buildA4Sheet(sheet: A4Sheet): string {
  const {
    title,
    header,
    subtitle,
    meta,
    body,
    locale = "en",
    direction = "ltr",
    extraCss,
    footer,
  } = sheet;
  return `<!DOCTYPE html><html lang="${escapeHtml(locale)}" dir="${escapeHtml(
    direction,
  )}"><head><meta charset="utf-8"><title>${escapeHtml(
    title,
  )}</title><style>${a4SheetCss(extraCss)}</style></head><body>${
    header ? `<div class="brand">${escapeHtml(header)}</div>` : ""
  }<h1>${escapeHtml(title)}</h1>${subtitle ? `<div class="subtitle">${escapeHtml(subtitle)}</div>` : ""}${
    meta ? `<div class="meta">${escapeHtml(meta)}</div>` : ""
  }${body}${footer ? `<div class="footer">${escapeHtml(footer)}</div>` : ""}</body></html>`;
}

/**
 * Prints a document: a hidden iframe carries it and prints from there.
 *
 * Never `window.print()` on the live page -- that would print the whole
 * application chrome instead of the sheet.
 *
 * `settleMs` gives the document a moment to paint first: some engines drop the
 * print call when the document has not finished its first paint.
 */
export function printA4Document(
  html: string,
  options: { settleMs?: number } = {},
): void {
  if (typeof document === "undefined") throw new Error("print document unavailable");
  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.left = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "none";
  iframe.setAttribute("aria-hidden", "true");
  document.body.appendChild(iframe);
  const trigger = () => {
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
    window.setTimeout(() => iframe.remove(), 2000);
  };
  try {
    const doc = iframe.contentWindow?.document;
    if (!doc) throw new Error("print document unavailable");
    doc.open();
    doc.write(html);
    doc.close();
    if (options.settleMs && options.settleMs > 0) {
      window.setTimeout(trigger, options.settleMs);
    } else {
      trigger();
    }
  } catch (error) {
    iframe.remove();
    throw error;
  }
}

/**
 * Money on paper.
 *
 * The same formatter the screen uses, so a printed sheet and the page it came
 * from never disagree about a digit -- and the currency travels with the
 * amount, which is the point of printing a statement at all.
 */
export function printMoney(value: unknown): string {
  return formatCurrency(value);
}

/** A quantity on paper: no currency, no sign noise. */
export function printQty(value: unknown): string {
  const n = Number(value ?? 0);
  if (Number.isNaN(n)) return String(value ?? "—");
  return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

/**
 * Small print helpers shared by the report surfaces.
 *
 * Deliberately narrow: the sheet content, the locale/direction defaults and
 * the error toasts stay with each feature (they legitimately differ), while
 * the meta-line composition and the build-and-print outcome are one shape.
 */
import { buildA4Sheet, printA4Document, type A4Sheet } from "@/lib/print/a4";

/** Join the header meta parts, dropping anything empty (" · " separated). */
export function reportMeta(parts: Array<string | null | undefined | false>): string {
  return parts.filter(Boolean).join(" · ");
}

export interface PrintSheetResult {
  ok: boolean;
  error?: unknown;
}

/**
 * Build the A4 document and hand it to the print engine.
 *
 * Returns the outcome instead of throwing so the caller decides how to
 * surface a failure (the financial and operational sheets toast; the daily
 * sheets leave it to their pages).
 */
export function buildAndPrintSheet(
  sheet: A4Sheet,
  options?: { settleMs?: number },
): PrintSheetResult {
  try {
    printA4Document(buildA4Sheet(sheet), options);
    return { ok: true };
  } catch (error) {
    return { ok: false, error };
  }
}

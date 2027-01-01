import i18n from "@/i18n";

/**
 * Pick the month label that matches the current UI language.
 * Arabic → `label_ar`, English → `label`, with safe fallbacks so a
 * missing field degrades to the other language instead of vanishing.
 * Accepts anything shaped like `ArchiveMonth` (or nullish, e.g. a dialog
 * target that has not been chosen yet).
 */
export function monthLabel(
  month: { label?: string; label_ar?: string } | null | undefined,
): string {
  if (!month) return "";
  const lng = (i18n.resolvedLanguage || i18n.language || "ar").toLowerCase();
  if (lng.startsWith("ar")) return month.label_ar || month.label || "";
  return month.label || month.label_ar || "";
}
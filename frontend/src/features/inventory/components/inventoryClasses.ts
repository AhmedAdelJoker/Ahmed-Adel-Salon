/**
 * Shared native-control classes for the inventory feature.
 * NATIVE_SELECT_CLASS is the contract for <select> elements that cannot use
 * the Radix Select primitive (datalist-style unit pickers, etc.).
 */
export const NATIVE_SELECT_CLASS =
  "h-11 w-full rounded-xl border border-line bg-sunken px-4 text-sm font-bold text-content outline-none transition-colors focus-visible:border-line-accent focus-visible:ring-2 focus-visible:ring-accent/30";
export const TEXTAREA_CLASS =
  "min-h-[84px] w-full resize-none rounded-xl border border-line bg-sunken p-3 text-sm font-bold text-content outline-none transition-colors placeholder:text-content-disabled focus-visible:border-line-accent focus-visible:ring-2 focus-visible:ring-accent/30";

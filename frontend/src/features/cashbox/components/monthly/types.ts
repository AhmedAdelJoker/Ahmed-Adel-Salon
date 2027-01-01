import type { TranslateFn } from "@/i18n";
/** Translator signature shared by the monthly-report pieces. */
export type Translator = TranslateFn;

/** A month on the calendar, as the report's selectors speak. */
export interface SelectedMonth {
  year: number;
  month: number;
}

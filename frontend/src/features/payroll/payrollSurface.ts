/**
 * The one card surface the payroll screen uses.
 *
 * The cards spoke two visual languages: some inherited the old chrome
 * (`border-line` / `bg-raised` / the premium radius) while others were built
 * on the semantic layer (`border-line` / `bg-raised` / the 2xl radius). The
 * border colours resolve to the same value, but the radii and the shadows did
 * not, so the screen read as two different products. One surface now, on
 * every card of the page.
 */
export const PAYROLL_CARD_SURFACE = "payroll-card rounded-2xl border border-line bg-raised shadow-soft";

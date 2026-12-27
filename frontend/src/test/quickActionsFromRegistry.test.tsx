import { describe, it, expect } from "vitest";

/**
 * The quick-action grid used to be a hand-written array of eight destinations
 * inside `QuickActions.tsx` -- a second copy of the navigation, sitting next to
 * the sidebar which already had the authoritative list in the route registry.
 * The two were free to disagree, and the grid was the one nobody thought to
 * update: rename a route in the registry and the sidebar follows while the grid
 * keeps pointing at the old path under a label nothing else uses.
 *
 * The component itself was dead (nothing rendered it) and has been removed;
 * the registry's `quick` flag is the one source of truth now, so the pins below
 * guard the registry entries themselves.
 */
import { getQuickNavItems } from "@/app/route-registry";

describe("quick navigation entries come from the route registry", () => {
  it("still offers something", () => {
    expect(getQuickNavItems().length).toBeGreaterThan(0);
  });

  it("covers the daily operations the old hand-written grid covered", () => {
    // The old hand-written list, as a set of destinations. Losing one silently
    // would be a real regression, so they are pinned rather than left to the
    // registry flag alone.
    const paths = new Set(getQuickNavItems().map((i) => i.to));

    for (const path of [
      "/manager/hr",
      "/owner/reports",
      "/inventory",
      // Bookings unified into /appointments (parallel front-desk work);
      // /bookings is now a redirect alias without a nav entry.
      "/appointments",
      "/owner/settings",
      // Security & Access consolidated into /owner/settings?tab=security
      // (Dec 2026); the quick entry is the settings route itself.
      "/activity-logs",
    ]) {
      expect(paths.has(path), `${path} is no longer a quick action`).toBe(true);
    }
  });

  it("gives every entry a unique key", () => {
    // Duplicate React keys are easy to miss in a test run and produce state
    // bleeding between rows rather than a visible failure.
    const keys = getQuickNavItems().map((i) => i.key);

    expect(new Set(keys).size).toBe(keys.length);
  });
});

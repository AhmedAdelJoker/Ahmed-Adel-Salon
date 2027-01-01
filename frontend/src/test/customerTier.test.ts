import { describe, expect, it } from "vitest";
import { getTierInfo, normalizeTier } from "@/features/customers/utils/customer";

describe("customer tier normalization", () => {
  it.each([
    ["Bronze", "bronze"],
    ["برونزي", "bronze"],
    ["Silver", "silver"],
    ["فضي", "silver"],
    ["Gold", "gold"],
    ["ذهبي", "gold"],
    ["  GOLD  ", "gold"],
    [null, "bronze"],
    ["", "bronze"],
    ["unknown-tier", "bronze"],
  ])("maps %s to %s", (raw, expected) => {
    expect(normalizeTier(raw)).toBe(expected);
  });

  it("always resolves a translation label for the stored shape", () => {
    // Regression: t("tier.Bronze") missed the lowercase key and rendered the
    // raw key in the archive details dialog.
    expect(getTierInfo("Bronze").label).toBe("tier.bronze");
    expect(getTierInfo("ذهبي").label).toBe("tier.gold");
    expect(getTierInfo("فضي").label).toBe("tier.silver");
  });

  it("shows an owner-defined tier by its own name instead of bronze (CUST-13)", () => {
    const custom = getTierInfo("Platinum");
    expect(custom.label).toBe("Platinum");
    expect(custom.label).not.toBe("tier.bronze");
    // Neutral badge, not the bronze one.
    expect(custom.bg).not.toBe(getTierInfo("bronze").bg);
    // Empty/unknown stays on the built-in fallback.
    expect(getTierInfo("").label).toBe("tier.bronze");
  });

  it("keeps tier badge text on WCAG-AA colors (CUST-23)", () => {
    // Measured in the light theme against the 10% tier tint over the card:
    // slate-400 2.37:1, amber-600 3.07:1 and orange-600 3.15:1 all failed
    // AA; these are the AA-safe replacements (dark theme variants included).
    expect(getTierInfo("silver").color).toBe("text-slate-600 dark:text-slate-300");
    expect(getTierInfo("gold").color).toBe("text-warning-content");
    expect(getTierInfo("bronze").color).toBe("text-orange-700 dark:text-orange-300");
  });
});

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
});

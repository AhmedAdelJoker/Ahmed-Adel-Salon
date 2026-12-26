import { describe, it, expect } from "vitest";
import { getDynamicTabs, getHiddenSteps } from "@/features/hr/utils/formTabs";
import type { TranslateFn } from "@/i18n";

const fakeT = ((key: string, options?: Record<string, unknown>) =>
  (options?.defaultValue as string | undefined) ?? key) as unknown as TranslateFn;

describe("getDynamicTabs", () => {
  it("pins the review step last for a barber", () => {
    const tabs = getDynamicTabs("barber", fakeT);
    expect(tabs[0].id).toBe("personal");
    expect(tabs[tabs.length - 1].id).toBe("review");
    expect(tabs.map((t) => t.id)).toContain("skills");
  });

  it("drops role-irrelevant steps for a cashier", () => {
    const ids = getDynamicTabs("cashier", fakeT).map((t) => t.id);
    expect(ids).not.toContain("skills");
    expect(ids).not.toContain("assistant");
    expect(ids[ids.length - 1]).toBe("review");
  });
});

describe("getHiddenSteps", () => {
  it("explains the dropped steps for a cashier", () => {
    const hidden = getHiddenSteps("cashier", fakeT);
    const ids = hidden.map((s) => s.id);
    expect(ids).toContain("skills");
    expect(ids).toContain("assistant");
    for (const step of hidden) {
      expect(step.reason.length).toBeGreaterThan(0);
    }
  });

  it("hides nothing for a barber assistant's supervisor role", () => {
    const hidden = getHiddenSteps("barber", fakeT);
    expect(hidden.map((s) => s.id)).not.toContain("skills");
  });
});

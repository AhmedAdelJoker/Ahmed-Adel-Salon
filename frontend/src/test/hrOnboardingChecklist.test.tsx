import { describe, it, expect, vi } from "vitest";
import "@/i18n";
import { fireEvent, render, screen } from "@testing-library/react";
import { OnboardingChecklist } from "@/features/hr";
import type { OnboardingStepRecord } from "@/features/hr/types";

const step = (
  overrides: Partial<OnboardingStepRecord> = {},
): OnboardingStepRecord =>
  ({
    id: 1,
    stepKey: "contract_signed",
    titleAr: "نسخة العقد الموقعة",
    titleEn: "Signed contract copy",
    position: 1,
    status: "pending",
    completedAt: null,
    completedById: null,
    ...overrides,
  }) as OnboardingStepRecord;

describe("OnboardingChecklist", () => {
  it("shows progress and reports a toggle as done", () => {
    const onToggleStatus = vi.fn();
    render(
      <OnboardingChecklist
        steps={[
          step({ id: 1, status: "done", completedAt: "2026-01-05" }),
          step({
            id: 2,
            stepKey: "health_certificate",
            titleAr: "الشهادة الصحية",
            titleEn: "Health certificate",
            position: 2,
          }),
        ]}
        onToggleStatus={onToggleStatus}
      />,
    );

    expect(screen.getByText(/1 من 2 مكتملة/)).toBeTruthy();

    fireEvent.click(screen.getByLabelText("الشهادة الصحية"));
    expect(onToggleStatus).toHaveBeenCalledWith(
      expect.objectContaining({ id: 2 }),
      "done",
    );
  });

  it("renders nothing when there are no steps", () => {
    const { container } = render(
      <OnboardingChecklist steps={[]} onToggleStatus={vi.fn()} />,
    );
    expect(container.firstChild).toBeNull();
  });
});

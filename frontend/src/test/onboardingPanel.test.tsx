import { describe, it, expect, vi, beforeEach } from "vitest";
import "@/i18n";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import i18n from "@/i18n";
import OnboardingPanel from "@/features/hr/components/OnboardingPanel";
import type { OnboardingSummaryRecord } from "@/features/hr/types";

/**
 * F-08 — the recent-hire onboarding panel on the HR page.
 *
 * Same staging-copy caveat as hrAlertsPanel.test: the new keys
 * (hr.onboardingPanelTitle, hr.onboardingPanelCount, …) live in
 * AUDIT_V3.1_HR_INVENTORY/i18n_staging/hr08.*.json until the merge lands, so
 * every text assertion compares against `i18n.t(...)` computed exactly the
 * way the component computes it — the suite passes pre- and post-merge.
 */

const navigateMock = vi.fn();

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>(
    "react-router-dom",
  );
  return {
    ...actual,
    useNavigate: () => navigateMock,
  };
});

const mockGet = vi.fn();

vi.mock("@/services/api", () => ({
  default: {
    get: (...args: unknown[]) => mockGet(...args),
  },
}));

/** Same lookup the component performs (owner namespace). */
function tr(key: string, options?: Record<string, unknown>): string {
  return i18n.t(key, { ns: "owner", ...options });
}

type PendingStep = OnboardingSummaryRecord["pending_steps"][number];

function pendingStep(
  id: number,
  overrides: Partial<PendingStep> = {},
): PendingStep {
  return {
    id,
    step_key: `step_${id}`,
    position: id,
    title_ar: `مهمة التهيئة رقم ${id}`,
    title_en: `Onboarding task ${id}`,
    ...overrides,
  };
}

/** A hire 2 of 4 through the checklist, two steps still pending. */
function summaryRecord(
  overrides: Partial<OnboardingSummaryRecord> = {},
): OnboardingSummaryRecord {
  return {
    employee_id: 12,
    full_name: "عمر صالح",
    hire_date: "2026-12-19",
    steps_done: 2,
    steps_total: 4,
    pending_steps: [pendingStep(1), pendingStep(2)],
    ...overrides,
  };
}

/** Fresh client per render — no cache leaks between tests. */
function renderPanel() {
  const client = new QueryClient();
  return render(
    <QueryClientProvider client={client}>
      <OnboardingPanel />
    </QueryClientProvider>,
  );
}

async function seed(records: OnboardingSummaryRecord[]) {
  mockGet.mockResolvedValue({ data: records });
}

describe("OnboardingPanel", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await i18n.changeLanguage("ar");
  });

  it("asks the backend for the recent-hire summary on mount", async () => {
    await seed([]);
    renderPanel();

    await waitFor(() =>
      expect(mockGet).toHaveBeenCalledWith("/employees/onboarding-summary", {
        params: { within_days: 30 },
      }),
    );
  });

  it("renders nothing when nobody needs onboarding", async () => {
    await seed([]);
    const { container } = renderPanel();

    await waitFor(() => expect(mockGet).toHaveBeenCalled());
    expect(container.firstChild).toBeNull();
  });

  it("stays hidden when the summary request fails", async () => {
    // A failure must not dress itself up as "nobody to onboard" with a red
    // face either: the panel is an addition to the page, never a blocker.
    mockGet.mockRejectedValue(new Error("offline"));
    const { container } = renderPanel();

    await waitFor(() => expect(mockGet).toHaveBeenCalled());
    expect(container.firstChild).toBeNull();
  });

  it("shows progress, the remaining count and pending titles in Arabic", async () => {
    await seed([summaryRecord()]); // 2/4 done, 2 pending
    renderPanel();

    expect(await screen.findByText("عمر صالح")).toBeTruthy();
    expect(screen.getByText(tr("hr.onboardingPanelTitle"))).toBeTruthy();
    expect(
      screen.getByText(tr("hr.onboardingPanelCount", { count: 1 })),
    ).toBeTruthy();

    // The progress bar carries the counters for assistive tech.
    const bar = screen.getByRole("progressbar");
    expect(bar.getAttribute("aria-valuenow")).toBe("2");
    expect(bar.getAttribute("aria-valuemax")).toBe("4");

    // Progress text, remaining count, and both pending step titles — in
    // Arabic; the English titles must not leak into the Arabic UI.
    expect(
      screen.getByText(tr("hr.onboardingProgress", { done: 2, total: 4 })),
    ).toBeTruthy();
    expect(
      screen.getByText(tr("hr.onboardingRemaining", { count: 2 })),
    ).toBeTruthy();
    expect(screen.getByText("مهمة التهيئة رقم 1")).toBeTruthy();
    expect(screen.getByText("مهمة التهيئة رقم 2")).toBeTruthy();
    expect(screen.queryByText("Onboarding task 1")).toBeNull();
  });

  it("collapses pending titles past three behind a +n badge", async () => {
    await seed([
      summaryRecord({
        steps_done: 1,
        steps_total: 6,
        pending_steps: [1, 2, 3, 4, 5].map((n) => pendingStep(n)),
      }),
    ]);
    renderPanel();

    expect(await screen.findByText("مهمة التهيئة رقم 1")).toBeTruthy();
    expect(screen.getByText("مهمة التهيئة رقم 2")).toBeTruthy();
    expect(screen.getByText("مهمة التهيئة رقم 3")).toBeTruthy();
    // Fourth and fifth are collapsed into the overflow badge.
    expect(screen.queryByText("مهمة التهيئة رقم 4")).toBeNull();
    expect(screen.queryByText("مهمة التهيئة رقم 5")).toBeNull();
    expect(
      screen.getByText(tr("hr.onboardingMoreSteps", { count: 2 })),
    ).toBeTruthy();
  });

  it("labels a hire with no checklist as not started", async () => {
    // steps_total = 0: the checklist was never created (legacy hire, or a
    // profile never opened). This is the state that most needs attention,
    // so it gets its own label instead of reading as "0 of 0 complete".
    await seed([
      summaryRecord({ steps_done: 0, steps_total: 0, pending_steps: [] }),
    ]);
    renderPanel();

    expect(
      await screen.findByText(tr("hr.onboardingNotStarted")),
    ).toBeTruthy();
    expect(screen.queryByText(tr("hr.onboardingComplete"))).toBeNull();
  });

  it("labels a finished checklist as complete", async () => {
    await seed([
      summaryRecord({ steps_done: 4, steps_total: 4, pending_steps: [] }),
    ]);
    renderPanel();

    expect(await screen.findByText(tr("hr.onboardingComplete"))).toBeTruthy();
    expect(
      screen.queryByText(tr("hr.onboardingRemaining", { count: 0 })),
    ).toBeNull();
  });

  it("opens the hire's profile when the row is clicked", async () => {
    await seed([summaryRecord({ employee_id: 42 })]);
    renderPanel();

    const row = await screen.findByRole("button", { name: /عمر صالح/ });
    fireEvent.click(row);

    // The profile route is /manager/hr/:id (route-registry), no tab param:
    // the panel's job is to land the manager on the hire's file.
    expect(navigateMock).toHaveBeenCalledWith("/manager/hr/42");
  });

  it("switches step titles to English when the UI is English", async () => {
    await i18n.changeLanguage("en");
    await seed([summaryRecord()]);
    renderPanel();

    expect(await screen.findByText("Onboarding task 1")).toBeTruthy();
    expect(screen.getByText("Onboarding task 2")).toBeTruthy();
    expect(screen.queryByText("مهمة التهيئة رقم 1")).toBeNull();
    // The panel chrome follows the language too.
    expect(screen.getByText(tr("hr.onboardingPanelTitle"))).toBeTruthy();
    expect(
      screen.getByText(tr("hr.onboardingRemaining", { count: 2 })),
    ).toBeTruthy();
  });
});

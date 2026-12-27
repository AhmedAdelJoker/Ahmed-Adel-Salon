import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@/i18n";
import { act, fireEvent, render, screen } from "@testing-library/react";
import i18n from "@/i18n";
import {
  ATTENDANCE_TOUR_SEEN_KEY,
  ATTENDANCE_TOUR_STEPS,
  AttendanceTour,
  useAttendanceTour,
} from "@/features/attendance/components/AttendanceTour";
import { AttendancePageHeader } from "@/features/attendance/components/AttendanceHeader";
import type { TranslateFn } from "@/features/attendance/utils/attendance";

/**
 * F-01 — guided onboarding tour for the attendance page.
 *
 * The tour's copy lives in `attendance.tour.*` (owner namespace) and is
 * staged for merge; until then i18next resolves those keys to the key
 * itself. Every text assertion below therefore compares against
 * `i18n.t(...)` computed exactly the way the component computes it, so the
 * suite passes both pre- and post-merge.
 */

/** Same lookup the component performs (owner namespace). */
function tr(key: string, options?: Record<string, unknown>): string {
  return i18n.t(key, { ns: "owner", ...options });
}

/**
 * The global setup mocks localStorage with a non-persistent spy; this test
 * needs real read-after-write semantics for the seen-flag, so each test
 * installs a fresh in-memory store.
 */
function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => (store.has(key) ? (store.get(key) as string) : null),
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    get length() {
      return store.size;
    },
  } as unknown as Storage;
}

/** Mounts a real element at the tour's first anchor with a measurable rect. */
function mountAnchor(id: string) {
  const el = document.createElement("button");
  el.id = id;
  document.body.appendChild(el);
  el.getBoundingClientRect = () =>
    ({
      left: 120,
      top: 60,
      width: 90,
      height: 42,
      right: 210,
      bottom: 102,
      x: 120,
      y: 60,
      toJSON: () => ({}),
    }) as DOMRect;
  return el;
}

function TourProbe() {
  const tour = useAttendanceTour({ autoStart: true, ready: true });
  return (
    <div>
      <button type="button" data-testid="probe-stop" onClick={tour.stop}>
        stop
      </button>
      <AttendanceTour open={tour.open} onClose={tour.stop} />
    </div>
  );
}

describe("AttendanceTour", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    global.localStorage = createMemoryStorage();
    await i18n.changeLanguage("ar");
    document.body.innerHTML = "";
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("opens as a modal dialog with the interpolated first-step counter", () => {
    render(<AttendanceTour open onClose={() => {}} />);

    const card = screen.getByTestId("attendance-tour-card");
    expect(card).toHaveAttribute("role", "dialog");
    expect(card).toHaveAttribute("aria-modal", "true");
    expect(card).toHaveAttribute("aria-labelledby", "attendance-tour-title");

    const total = ATTENDANCE_TOUR_STEPS.length;
    expect(screen.getByTestId("attendance-tour-counter").textContent).toBe(
      tr("attendance.tour.stepCounter", { current: 1, total }),
    );
    expect(screen.getByText(tr(ATTENDANCE_TOUR_STEPS[0].titleKey))).toBeTruthy();
    expect(screen.getByText(tr(ATTENDANCE_TOUR_STEPS[0].bodyKey))).toBeTruthy();

    // First step: no "prev", next present, skip present.
    expect(screen.queryByTestId("attendance-tour-prev")).toBeNull();
    expect(screen.getByTestId("attendance-tour-next")).toBeTruthy();
    expect(screen.getByTestId("attendance-tour-skip")).toBeTruthy();
  });

  it("navigates with next/prev and updates the counter and title", () => {
    render(<AttendanceTour open onClose={() => {}} />);
    const total = ATTENDANCE_TOUR_STEPS.length;

    fireEvent.click(screen.getByTestId("attendance-tour-next"));
    expect(screen.getByTestId("attendance-tour-counter").textContent).toBe(
      tr("attendance.tour.stepCounter", { current: 2, total }),
    );
    expect(screen.getByText(tr(ATTENDANCE_TOUR_STEPS[1].titleKey))).toBeTruthy();

    fireEvent.click(screen.getByTestId("attendance-tour-prev"));
    expect(screen.getByTestId("attendance-tour-counter").textContent).toBe(
      tr("attendance.tour.stepCounter", { current: 1, total }),
    );
    expect(screen.getByText(tr(ATTENDANCE_TOUR_STEPS[0].titleKey))).toBeTruthy();
  });

  it("skip closes the tour and persists the seen flag", () => {
    const onClose = vi.fn();
    render(<AttendanceTour open onClose={onClose} />);

    fireEvent.click(screen.getByTestId("attendance-tour-skip"));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(ATTENDANCE_TOUR_SEEN_KEY)).toBe("1");
  });

  it("Escape closes the tour", () => {
    const onClose = vi.fn();
    render(<AttendanceTour open onClose={onClose} />);

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows finish on the last step, closes from there and persists the flag", () => {
    const onClose = vi.fn();
    render(<AttendanceTour open onClose={onClose} />);

    for (let i = 1; i < ATTENDANCE_TOUR_STEPS.length; i += 1) {
      fireEvent.click(screen.getByTestId("attendance-tour-next"));
    }

    expect(screen.queryByTestId("attendance-tour-next")).toBeNull();
    const done = screen.getByTestId("attendance-tour-done");
    expect(done.textContent).toBe(tr("attendance.tour.done"));
    fireEvent.click(done);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(ATTENDANCE_TOUR_SEEN_KEY)).toBe("1");
  });

  it("renders centered without a spotlight when the anchor is missing, and spotlights it once present", () => {
    render(<AttendanceTour open onClose={() => {}} />);

    // Step 2 anchors `attendance-tab-today`; nothing with that id exists
    // yet → no hole, no panels, card still renders (no crash).
    fireEvent.click(screen.getByTestId("attendance-tour-next"));
    expect(screen.queryByTestId("attendance-tour-spotlight")).toBeNull();
    expect(screen.getByTestId("attendance-tour-card")).toBeTruthy();

    // Mount the anchor with a real rect and step away/back to re-measure.
    mountAnchor("attendance-tab-today");
    fireEvent.click(screen.getByTestId("attendance-tour-prev"));
    fireEvent.click(screen.getByTestId("attendance-tour-next"));

    expect(screen.getByTestId("attendance-tour-spotlight")).toBeTruthy();
    // Four backdrop panels surround the hole; the hole itself stays open.
    expect(
      screen.getAllByTestId("attendance-tour-backdrop-panel").length,
    ).toBe(4);
    expect(screen.getByTestId("attendance-tour-card")).toBeTruthy();
  });

  it("auto-starts once on first visit and records the flag when stopped", () => {
    vi.useFakeTimers();
    const { unmount } = render(<TourProbe />);
    expect(screen.queryByTestId("attendance-tour-card")).toBeNull();

    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(screen.getByTestId("attendance-tour-card")).toBeTruthy();

    fireEvent.click(screen.getByTestId("probe-stop"));
    expect(screen.queryByTestId("attendance-tour-card")).toBeNull();
    expect(localStorage.getItem(ATTENDANCE_TOUR_SEEN_KEY)).toBe("1");
    unmount();
  });

  it("does not auto-start when the tour was already seen", () => {
    localStorage.setItem(ATTENDANCE_TOUR_SEEN_KEY, "1");
    vi.useFakeTimers();

    render(<TourProbe />);
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(screen.queryByTestId("attendance-tour-card")).toBeNull();
  });

  it("header re-run button appears only when onShowTour is provided", () => {
    // Stub t so the assertions stay stable pre-merge (keys resolve to keys).
    const stubT = ((key: string) => key) as TranslateFn;
    const onShowTour = vi.fn();

    const { unmount } = render(
      <AttendancePageHeader t={stubT} onShowTour={onShowTour} />,
    );
    const button = screen.getByRole("button", {
      name: "attendance.tour.reopen",
    });
    fireEvent.click(button);
    expect(onShowTour).toHaveBeenCalledTimes(1);
    unmount();

    render(<AttendancePageHeader t={stubT} />);
    expect(
      screen.queryByRole("button", { name: "attendance.tour.reopen" }),
    ).toBeNull();
  });
});

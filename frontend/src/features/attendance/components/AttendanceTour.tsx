import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { useTranslation } from "react-i18next";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * Dependency-free guided tour of the attendance page.
 *
 * No tour library is installed (and none is wanted for six static steps), so
 * the overlay is hand-rolled: a spotlight "hole" cut out of a dimmed backdrop
 * with four positioned panels, plus a tooltip card that follows the anchored
 * element. The card is a real `role="dialog"` with a focus trap, Escape to
 * close, and clamped RTL/LTR-safe positioning.
 *
 * Persistence: `attendance-tour-seen-v1` in localStorage. The page auto-starts
 * the tour once via `useAttendanceTour({ autoStart: true })` after its first
 * data load; the header's re-run button calls `start()` directly.
 */

export const ATTENDANCE_TOUR_SEEN_KEY = "attendance-tour-seen-v1";

/** Breathing room between the anchored element and the spotlight edge. */
const SPOTLIGHT_PADDING = 8;
/** Auto-start delay after the page reports ready — lets the shell paint. */
const AUTO_START_DELAY_MS = 300;

export interface AttendanceTourStep {
  /**
   * DOM id of the element to spotlight (the area tabs render stable
   * `attendance-tab-<id>` buttons). Missing, hidden or zero-sized anchors
   * fall back to a centered card with no hole — the tour never crashes or
   * spotlights nothing.
   */
  anchorId?: string;
  /** i18n key (owner namespace) of the step title. */
  titleKey: string;
  /** i18n key (owner namespace) of the step body. */
  bodyKey: string;
}

/** The four top-level areas plus an overview and a closing step (6 total). */
export const ATTENDANCE_TOUR_STEPS: readonly AttendanceTourStep[] = [
  {
    titleKey: "attendance.tour.intro.title",
    bodyKey: "attendance.tour.intro.body",
  },
  {
    anchorId: "attendance-tab-today",
    titleKey: "attendance.tour.today.title",
    bodyKey: "attendance.tour.today.body",
  },
  {
    anchorId: "attendance-tab-records",
    titleKey: "attendance.tour.records.title",
    bodyKey: "attendance.tour.records.body",
  },
  {
    anchorId: "attendance-tab-leaves",
    titleKey: "attendance.tour.leaves.title",
    bodyKey: "attendance.tour.leaves.body",
  },
  {
    anchorId: "attendance-tab-financial",
    titleKey: "attendance.tour.financial.title",
    bodyKey: "attendance.tour.financial.body",
  },
  {
    titleKey: "attendance.tour.end.title",
    bodyKey: "attendance.tour.end.body",
  },
];

interface TourRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Reads the seen-flag defensively — private mode/quota must not throw. */
export function hasSeenAttendanceTour(): boolean {
  try {
    return localStorage.getItem(ATTENDANCE_TOUR_SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

export function markAttendanceTourSeen(): void {
  try {
    localStorage.setItem(ATTENDANCE_TOUR_SEEN_KEY, "1");
  } catch {
    // Storage unavailable: the tour simply may auto-start again.
  }
}

export interface UseAttendanceTourOptions {
  /** Auto-start once on first visit (never seen before). Default false. */
  autoStart?: boolean;
  /** Gate for auto-start — the page passes its post-load state. Default true. */
  ready?: boolean;
}

/**
 * Owns the tour's open state for a page. `stop()` closes AND records the
 * seen-flag, so every close path (skip, finish, Escape, X) persists it.
 */
export function useAttendanceTour(options?: UseAttendanceTourOptions) {
  const autoStart = options?.autoStart ?? false;
  const ready = options?.ready ?? true;
  const [open, setOpen] = useState(false);

  const start = useCallback(() => setOpen(true), []);
  const stop = useCallback(() => {
    setOpen(false);
    markAttendanceTourSeen();
  }, []);

  // The effect re-runs only when autoStart/ready change; the seen-check makes
  // a repeat run (e.g. a refresh flipping `ready` off and on) a no-op, and
  // setOpen(true) is idempotent if two runs overlap.
  useEffect(() => {
    if (!autoStart || !ready) return;
    if (hasSeenAttendanceTour()) return;
    const timer = window.setTimeout(() => setOpen(true), AUTO_START_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [autoStart, ready]);

  return { open, start, stop };
}

/** One dimmed rectangle around the spotlight hole; also swallows clicks. */
function BackdropPanel({ style }: { style: CSSProperties }) {
  return (
    <div
      aria-hidden="true"
      data-testid="attendance-tour-backdrop-panel"
      className="fixed bg-black/45"
      style={style}
    />
  );
}

export function AttendanceTour({
  open,
  onClose,
  steps = ATTENDANCE_TOUR_STEPS,
}: {
  open: boolean;
  onClose: () => void;
  steps?: readonly AttendanceTourStep[];
}) {
  const { t } = useTranslation("owner");
  const [stepIndex, setStepIndex] = useState(0);
  const [rect, setRect] = useState<TourRect | null>(null);
  const [cardPos, setCardPos] = useState<{ top: number; left: number } | null>(
    null,
  );
  const cardRef = useRef<HTMLDivElement | null>(null);

  const total = steps.length;
  const safeIndex = Math.min(Math.max(stepIndex, 0), Math.max(total - 1, 0));
  const step = steps[safeIndex];
  const isLast = safeIndex >= total - 1;

  // Every open starts from the top — a re-run should not resume mid-tour.
  useEffect(() => {
    if (open) setStepIndex(0);
  }, [open]);

  const measure = useCallback(() => {
    const anchorId = step?.anchorId;
    if (!open || !anchorId) {
      setRect(null);
      return;
    }
    const el = document.getElementById(anchorId);
    if (!el) {
      setRect(null);
      return;
    }
    const box = el.getBoundingClientRect();
    // Zero/negative rects mean the anchor is hidden (e.g. the tab row is
    // collapsed on small screens): skip the spotlight, center the card.
    if (box.width <= 0 || box.height <= 0) {
      setRect(null);
      return;
    }
    setRect({
      left: box.left,
      top: box.top,
      width: box.width,
      height: box.height,
    });
  }, [open, step]);

  // Measure before paint, then keep up with resizes and scrolls (capture:
  // the tab row scrolls horizontally inside its own container).
  useLayoutEffect(() => {
    measure();
  }, [measure]);

  useEffect(() => {
    if (!open) return;
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [open, measure]);

  // Position the card: below the hole when there is room, else above, always
  // clamped inside the viewport; centered when there is no hole.
  useLayoutEffect(() => {
    if (!open) {
      setCardPos(null);
      return;
    }
    const card = cardRef.current;
    if (!card) return;
    const vw = window.innerWidth || 1024;
    const vh = window.innerHeight || 768;
    // jsdom reports 0 for layout sizes; fall back to sensible design widths
    // so the clamp math stays exercised instead of dividing by nothing.
    const cw = card.offsetWidth || 384;
    const ch = card.offsetHeight || 192;
    const margin = 16;
    const gap = 12;
    let top: number;
    let left: number;
    if (rect) {
      const below = rect.top + rect.height + SPOTLIGHT_PADDING + gap;
      top =
        below + ch <= vh - margin
          ? below
          : rect.top - SPOTLIGHT_PADDING - gap - ch;
      if (top < margin) top = margin;
      if (top + ch > vh - margin) top = Math.max(margin, vh - margin - ch);
      left = rect.left + rect.width / 2 - cw / 2;
    } else {
      top = (vh - ch) / 2;
      left = (vw - cw) / 2;
    }
    left = Math.min(Math.max(left, margin), Math.max(margin, vw - cw - margin));
    setCardPos({ top, left });
  }, [open, safeIndex, rect]);

  // Keep focus inside the card: focus it on open and on every step change so
  // screen readers announce the new title.
  useEffect(() => {
    if (!open) return;
    cardRef.current?.focus();
  }, [open, safeIndex]);

  // Escape closes from anywhere while open (focus may sit on the card or
  // have drifted to the document).
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        markAttendanceTourSeen();
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  // Simple focus trap: Tab wraps between the card's own buttons.
  const handleCardKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Tab") return;
    const card = cardRef.current;
    if (!card) return;
    const focusables = Array.from(
      card.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      ),
    );
    if (focusables.length === 0) {
      e.preventDefault();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;
    const inside = active instanceof HTMLElement && card.contains(active);
    if (e.shiftKey) {
      if (!inside || active === first || active === card) {
        e.preventDefault();
        last.focus();
      }
    } else if (!inside || active === last) {
      e.preventDefault();
      first.focus();
    }
  };

  const close = () => {
    markAttendanceTourSeen();
    onClose();
  };

  if (!open || !step) return null;

  const pad = SPOTLIGHT_PADDING;
  const holeTop = rect ? rect.top - pad : 0;
  const holeBottom = rect ? rect.top + rect.height + pad : 0;
  const holeLeft = rect ? rect.left - pad : 0;
  const holeRight = rect ? rect.left + rect.width + pad : 0;

  // Portal to <body>: the page shell wraps content in transformed ancestors
  // (framer-motion page transitions), which create stacking contexts that trap
  // `fixed` descendants below the app sidebar (z-40 slot). Rendering through a
  // portal puts the overlay in the root stacking context so its z-[60]/z-[70]
  // actually win — same approach Radix Dialog uses.
  return createPortal(
    <div className="fixed inset-0 z-[60]" data-testid="attendance-tour">
      {rect ? (
        <>
          {/* Four panels dim the page around the hole and absorb clicks
              outside the anchored element; the hole itself stays interactive
              (the tab remains clickable mid-tour). */}
          <BackdropPanel
            style={{ left: 0, top: 0, width: "100%", height: Math.max(0, holeTop) }}
          />
          <BackdropPanel
            style={{
              left: 0,
              top: holeBottom,
              width: "100%",
              height: `calc(100% - ${holeBottom}px)`,
            }}
          />
          <BackdropPanel
            style={{
              left: 0,
              top: holeTop,
              width: Math.max(0, holeLeft),
              height: rect.height + pad * 2,
            }}
          />
          <BackdropPanel
            style={{
              left: holeRight,
              top: holeTop,
              right: 0,
              height: rect.height + pad * 2,
            }}
          />
          <div
            aria-hidden="true"
            data-testid="attendance-tour-spotlight"
            className="pointer-events-none fixed rounded-xl border-2 border-accent/70"
            style={{
              left: holeLeft,
              top: holeTop,
              width: rect.width + pad * 2,
              height: rect.height + pad * 2,
            }}
          />
        </>
      ) : (
        <div
          aria-hidden="true"
          data-testid="attendance-tour-backdrop-panel"
          className="fixed inset-0 bg-black/45"
        />
      )}

      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="attendance-tour-title"
        aria-describedby="attendance-tour-body"
        tabIndex={-1}
        onKeyDown={handleCardKeyDown}
        data-testid="attendance-tour-card"
        className="fixed z-[70] w-[min(92vw,24rem)] rounded-2xl border border-line bg-raised p-4 shadow-2xl outline-none"
        style={
          cardPos
            ? { top: cardPos.top, left: cardPos.left }
            : { top: "50%", left: "50%", transform: "translate(-50%, -50%)" }
        }
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-black tracking-wide text-content-secondary">
            {t("attendance.tour.title")}
          </span>
          <div className="flex items-center gap-2">
            <span
              className="text-[11px] font-black tabular-nums text-content-secondary"
              data-testid="attendance-tour-counter"
            >
              {t("attendance.tour.stepCounter", {
                current: safeIndex + 1,
                total,
              })}
            </span>
            <button
              type="button"
              onClick={close}
              aria-label={t("attendance.tour.ariaClose")}
              data-testid="attendance-tour-close"
              className="flex h-7 w-7 items-center justify-center rounded-lg text-content-secondary transition-colors hover:bg-sunken hover:text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>
        </div>

        <h2
          id="attendance-tour-title"
          className="mt-1.5 text-base font-black text-content"
        >
          {t(step.titleKey)}
        </h2>
        <p
          id="attendance-tour-body"
          className="mt-1.5 text-sm font-semibold leading-relaxed text-content-secondary"
        >
          {t(step.bodyKey)}
        </p>

        <div className="mt-4 flex items-center justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-9 rounded-xl"
            onClick={close}
            data-testid="attendance-tour-skip"
          >
            {t("attendance.tour.skip")}
          </Button>
          <div className="flex items-center gap-2">
            {safeIndex > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9 rounded-xl"
                onClick={() => setStepIndex(safeIndex - 1)}
                data-testid="attendance-tour-prev"
              >
                {t("attendance.tour.prev")}
              </Button>
            )}
            {isLast ? (
              <Button
                type="button"
                size="sm"
                className="h-9 rounded-xl shadow-sm"
                onClick={close}
                data-testid="attendance-tour-done"
              >
                {t("attendance.tour.done")}
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                className="h-9 rounded-xl shadow-sm"
                onClick={() => setStepIndex(safeIndex + 1)}
                data-testid="attendance-tour-next"
              >
                {t("attendance.tour.next")}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export default AttendanceTour;

import toast from "react-hot-toast";

import i18n from "@/i18n";

/**
 * Success toast with an Undo action — the one pattern for reversible
 * front-desk writes (status changes, cancellations, drag moves). The
 * caller owns the revert operation; this helper only owns the feedback
 * surface so every surface gets the same look, duration and dismissal.
 */
export function showUndoToast(
  message: string,
  onUndo: () => Promise<void> | void,
  options?: { duration?: number; undoLabel?: string },
) {
  toast(
    (instance) => (
      <span className="flex items-center gap-3">
        <span>{message}</span>
        <button
          type="button"
          className="shrink-0 font-black underline underline-offset-2"
          onClick={async () => {
            toast.dismiss(instance.id);
            try {
              await onUndo();
            } catch {
              // Callers that need a specific error message handle their own
              // failures inside onUndo; this is the last-resort guard so a
              // rejected revert never surfaces as an unhandled rejection.
            }
          }}
        >
          {options?.undoLabel ?? i18n.t("common:actions.undo")}
        </button>
      </span>
    ),
    { duration: options?.duration ?? 6000 },
  );
}

import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

type SaveBarProps = {
  /** Human-readable save status ("Unsaved changes", "Saved", …). */
  statusText: string;
  hintText?: string;
  /** Number of modified fields; shown next to the status when > 0. */
  dirtyCount?: number;
  /** Set while a save conflict was dismissed but not resolved. */
  conflictMessage?: string | null;
  onReviewConflict?: () => void;
  canSave: boolean;
  canRevert: boolean;
  saving: boolean;
  onRevert: () => void;
};

/**
 * Sticky save bar pinned to the bottom of a settings form. One place owns the
 * status line, the unsaved-changes count and the save/revert actions so every
 * tab behaves the same way. The save button submits the surrounding form.
 */
export function SaveBar({
  statusText,
  hintText,
  dirtyCount = 0,
  conflictMessage,
  onReviewConflict,
  canSave,
  canRevert,
  saving,
  onRevert,
}: SaveBarProps) {
  const { t: ot } = useTranslation("owner");

  return (
    <div
      className="sticky bottom-2 z-10 flex flex-col-reverse items-stretch justify-between gap-3 rounded-2xl border border-line bg-raised/95 backdrop-blur-xl p-4 shadow-elev2 sm:flex-row sm:items-center"
      aria-live="polite"
    >
      <div className="space-y-1">
        {conflictMessage && onReviewConflict ? (
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant="warning"
              className="rounded-full px-3 py-1 text-label-sm font-semibold"
            >
              {ot("settings.conflictUnresolved")}
            </Badge>
            <Button
              type="button"
              variant="ghost"
              className="h-auto p-0 text-label-sm font-semibold text-accent underline"
              onClick={onReviewConflict}
            >
              {ot("settings.conflictReview")}
            </Button>
          </div>
        ) : null}
        <span
          className="block text-xs font-semibold text-content-secondary"
          aria-busy={saving}
        >
          {statusText}
          {dirtyCount > 0 ? (
            <span className="ms-2 tabular-nums">
              ({ot("settings.unsavedFieldsCount", { count: dirtyCount })})
            </span>
          ) : null}
        </span>
        {hintText ? (
          <p className="text-label-sm text-content-secondary">{hintText}</p>
        ) : null}
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
        <Button
          type="button"
          variant="outline"
          onClick={onRevert}
          disabled={!canRevert}
          className="h-11 rounded-xl px-6 text-xs font-semibold active:scale-100"
        >
          {ot("settings.revert")}
        </Button>
        <Button
          type="submit"
          loading={saving}
          disabled={!canSave}
          className="h-11 rounded-xl px-8 text-xs font-semibold active:scale-100"
        >
          {ot("settings.saveShop")}
        </Button>
      </div>
    </div>
  );
}

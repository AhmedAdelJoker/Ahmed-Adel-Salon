import { useTranslation } from "react-i18next";
import { AlertTriangle, CheckCircle2, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/core/utils";

type SaveBarProps = {
  /** Human-readable save status ("Unsaved changes", "Saved", …). */
  statusText: string;
  hintText?: string;
  /** Number of modified fields; shown next to the status when > 0. */
  dirtyCount?: number;
  /** Boolean dirty flag for tabs that don't count individual fields. */
  dirty?: boolean;
  /** Set while a save conflict was dismissed but not resolved. */
  conflictMessage?: string | null;
  onReviewConflict?: () => void;
  canSave: boolean;
  canRevert: boolean;
  saving: boolean;
  onRevert: () => void;
  /**
   * Standalone mode (tabs without a surrounding <form>): renders a labeled
   * button wired to `onSave` instead of the default shop submit button.
   */
  saveLabel?: string;
  onSave?: () => void;
  revertLabel?: string;
  /** Tabs whose revert lives elsewhere (or nowhere) hide the button. */
  hideRevert?: boolean;
  /** The Ctrl+S hint only makes sense where the shortcut is actually bound. */
  showShortcutHint?: boolean;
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
  dirty = false,
  conflictMessage,
  onReviewConflict,
  canSave,
  canRevert,
  saving,
  onRevert,
  saveLabel,
  onSave,
  revertLabel,
  hideRevert = false,
  showShortcutHint = true,
}: SaveBarProps) {
  const { t: ot } = useTranslation("owner");
  const isDirty = dirtyCount > 0 || dirty;

  // One status dot for the whole bar: conflict/dirty need attention (warning),
  // saving is live (accent, pulsing), a clean form is confirmed (success).
  const statusTone = conflictMessage
    ? "bg-warning"
    : saving
      ? "animate-pulse bg-accent"
      : isDirty
        ? "bg-warning"
        : "bg-success";
  const StatusIcon = saving ? Loader2 : conflictMessage ? AlertTriangle : CheckCircle2;

  return (
    <div
      className="sticky bottom-3 z-20 flex flex-col-reverse items-stretch justify-between gap-3 rounded-2xl border border-line bg-raised/90 p-3 shadow-elev3 backdrop-blur-xl sm:flex-row sm:items-center sm:p-4 print:hidden"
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
        <span className="flex items-center gap-2" aria-busy={saving}>
          <span className="relative flex h-5 w-5 shrink-0 items-center justify-center">
            <span
              className={cn(
                "absolute inline-flex h-2.5 w-2.5 rounded-full opacity-40",
                statusTone,
                !saving && !isDirty && !conflictMessage && "hidden",
              )}
              aria-hidden="true"
            />
            <StatusIcon
              size={16}
              className={cn(
                "relative shrink-0",
                saving
                  ? "animate-spin text-accent"
                  : conflictMessage || isDirty
                    ? "text-warning"
                    : "text-success",
              )}
              aria-hidden="true"
            />
          </span>
          <span className="text-sm font-semibold leading-snug text-content">
            {statusText}
            {dirtyCount > 0 ? (
              <Badge
                variant="warning"
                className="ms-2 rounded-full px-2 py-0.5 align-middle text-[11px] font-bold tabular-nums"
              >
                {ot("settings.unsavedFieldsCount", { count: dirtyCount })}
              </Badge>
            ) : null}
          </span>
        </span>
        {hintText ? (
          <p className="text-xs leading-relaxed text-content-tertiary">{hintText}</p>
        ) : null}
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
        {showShortcutHint ? (
          <span
            dir="ltr"
          aria-hidden="true"
          className="hidden items-center gap-1 text-[11px] font-semibold text-content-tertiary xl:inline-flex"
        >
          <kbd className="rounded-md border border-line bg-sunken px-1.5 py-0.5 font-mono text-[10px] font-bold">
            Ctrl
          </kbd>
          +
          <kbd className="rounded-md border border-line bg-sunken px-1.5 py-0.5 font-mono text-[10px] font-bold">
            S
          </kbd>
          <span className="ms-1">{ot("settings.saveShortcutHint")}</span>
          </span>
        ) : null}
        {!hideRevert ? (
          <Button
            type="button"
            variant="outline"
            onClick={onRevert}
            disabled={!canRevert}
            className="h-11 rounded-xl px-6 text-xs font-semibold active:scale-100"
          >
            {revertLabel ?? ot("settings.revert")}
          </Button>
        ) : null}
        <Button
          type={onSave ? "button" : "submit"}
          onClick={onSave}
          loading={saving}
          disabled={!canSave}
          className="h-11 rounded-xl px-8 text-xs font-semibold shadow-glow active:scale-100"
        >
          {saveLabel ?? ot("settings.saveShop")}
        </Button>
      </div>
    </div>
  );
}

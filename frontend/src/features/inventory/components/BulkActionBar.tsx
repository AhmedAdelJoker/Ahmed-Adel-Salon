import { AnimatePresence, motion } from "framer-motion";
import { Archive, RotateCcw, Clipboard, X, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { countOption } from "@/features/inventory";

interface BulkActionBarProps {
  /** Number of rows selected on this page. */
  count: number;
  /** "active" tab archives the selection; "archived" tab restores it. */
  mode: "active" | "archived";
  busy: boolean;
  /**
   * Whether the signed-in role may archive/restore.
   *
   * The server refuses the archive endpoint with 403 for anyone below
   * management, so the button is disabled for those roles instead of offering
   * an action that can only fail.
   */
  canArchive?: boolean;
  onArchiveOrRestore: () => void;
  onCopyPurchaseList: () => void;
  onClear: () => void;
}

/**
 * The bulk-operation rail. Appears only while something is selected, with the
 * selected count always visible -- a bulk action on an invisible selection is
 * how the wrong shelf ends up archived.
 *
 * Anchored to the bottom of the viewport with elevated chrome so it reads as
 * a floating action dock: visible above dense lists, clear of the mobile nav.
 */
export function BulkActionBar({
  count,
  mode,
  busy,
  canArchive = true,
  onArchiveOrRestore,
  onCopyPurchaseList,
  onClear,
}: BulkActionBarProps) {
  const { t } = useTranslation("owner");
  const selected = countOption(count);

  return (
    <AnimatePresence>
      {count > 0 && (
        <div
          aria-live="polite"
          role="region"
          aria-label={t("inventory.bulkSelected", { count: selected })}
          className="pointer-events-none fixed inset-x-0 bottom-20 z-40 flex justify-center px-4 lg:bottom-6"
        >
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 380, damping: 32 }}
            className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-2 rounded-2xl border border-line-accent/40 bg-raised/95 px-3 py-2.5 shadow-elev4 backdrop-blur-md"
          >
            <span className="inline-flex h-9 items-center rounded-pill bg-accent/10 px-3 text-[11px] font-black tabular-nums text-accent">
              {t("inventory.bulkSelected", { count: selected })}
            </span>
            <span className="hidden h-5 w-px bg-line sm:block" aria-hidden />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="h-9 rounded-xl text-[11px] focus-visible:ring-2 focus-visible:ring-accent/50"
              onClick={onArchiveOrRestore}
              disabled={busy || !canArchive}
              title={
                canArchive
                  ? undefined
                  : t("inventory.bulkArchiveOwnerOnly")
              }
            >
              {busy ? (
                <Loader2 size={13} className="me-1.5 animate-spin" aria-hidden />
              ) : mode === "active" ? (
                <Archive size={13} className="me-1.5" aria-hidden />
              ) : (
                <RotateCcw size={13} className="me-1.5" aria-hidden />
              )}
              {mode === "active"
                ? t("inventory.bulkArchive")
                : t("inventory.bulkRestore")}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 rounded-xl text-[11px] focus-visible:ring-2 focus-visible:ring-accent/50"
              onClick={onCopyPurchaseList}
              disabled={busy}
              title={t("inventory.purchaseCopyTitle")}
            >
              <Clipboard size={13} className="me-1.5" aria-hidden />
              {t("inventory.purchaseCopyTitle")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-9 w-9 rounded-xl p-0 focus-visible:ring-2 focus-visible:ring-accent/50"
              onClick={onClear}
              disabled={busy}
              aria-label={t("inventory.bulkClear")}
              title={t("inventory.bulkClear")}
            >
              <X size={15} aria-hidden />
            </Button>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

export default BulkActionBar;

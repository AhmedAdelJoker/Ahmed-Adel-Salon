import { useState } from "react";
import { Bookmark, BookmarkPlus, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { useExpenseSavedViews } from "@/features/expenses/hooks/useExpenseSavedViews";
import type { ExpenseSavedView, ExpenseSavedViewPayload } from "@/types/expenses";

/**
 * Saved expense views: named per-user snapshots of the ledger filters,
 * stored server-side through the shared /saved-views API (kind=expenses).
 */
export function ExpenseSavedViewsMenu({
  current,
  onApply,
}: {
  current: ExpenseSavedViewPayload;
  onApply: (payload: ExpenseSavedViewPayload) => void;
}) {
  const { t } = useTranslation("owner");
  const { savedViews, saveView, deleteView, saving } = useExpenseSavedViews();
  const [saveOpen, setSaveOpen] = useState(false);
  const [name, setName] = useState("");
  const [deleting, setDeleting] = useState<ExpenseSavedView | null>(null);

  const submitSave = async () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    try {
      await saveView(trimmed, current);
      setSaveOpen(false);
      setName("");
    } catch {
      // The hook already surfaced the server error; keep the dialog open.
    }
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="outline"
            className="h-11 shrink-0 gap-1.5 rounded-xl border-line bg-sunken px-3 text-[11px] font-black text-content-secondary hover:bg-raised hover:text-content"
            aria-label={t("expenses.savedViews.label")}
          >
            <Bookmark size={14} aria-hidden="true" />
            <span className="hidden sm:inline">{t("expenses.savedViews.label")}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-60 rounded-2xl">
          {savedViews.length === 0 ? (
            <DropdownMenuItem disabled>{t("expenses.savedViews.empty")}</DropdownMenuItem>
          ) : (
            savedViews.map((view) => (
              <DropdownMenuItem
                key={view.id}
                onSelect={() => onApply(view.payload)}
                className="gap-2 rounded-xl"
              >
                <span className="min-w-0 flex-1 truncate font-bold">{view.name}</span>
                <button
                  type="button"
                  aria-label={`${t("expenses.savedViews.deleteTitle")}: ${view.name}`}
                  title={t("expenses.savedViews.deleteTitle")}
                  className="shrink-0 rounded-md p-1 text-danger transition-colors hover:bg-danger-soft"
                  onClick={(event) => {
                    event.stopPropagation();
                    setDeleting(view);
                  }}
                >
                  <Trash2 size={13} aria-hidden="true" />
                </button>
              </DropdownMenuItem>
            ))
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={() => setSaveOpen(true)}
            className="gap-2 rounded-xl font-black"
          >
            <BookmarkPlus size={14} aria-hidden="true" />
            {t("expenses.savedViews.saveCurrent")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={saveOpen} onOpenChange={setSaveOpen}>
        <DialogContent className="rounded-3xl">
          <DialogHeader>
            <DialogTitle>{t("expenses.savedViews.saveCurrent")}</DialogTitle>
            <DialogDescription className="text-[11px] font-bold text-content-secondary">
              {t("expenses.savedViews.saveDesc")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="expense-saved-view-name">{t("expenses.savedViews.nameLabel")}</Label>
            <Input
              id="expense-saved-view-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void submitSave();
              }}
              placeholder={t("expenses.savedViews.namePlaceholder")}
              className="h-11 rounded-xl"
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setSaveOpen(false)}
              className="rounded-xl"
            >
              {t("expenses.cancel")}
            </Button>
            <Button
              type="button"
              onClick={() => void submitSave()}
              disabled={saving || !name.trim()}
              className="rounded-xl"
            >
              {t("expenses.savedViews.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t("expenses.savedViews.deleteTitle")}
        description={t("expenses.savedViews.deleteDesc")}
        onConfirm={async () => {
          if (deleting) {
            try {
              await deleteView(deleting.id);
            } catch {
              // Error toast already shown by the hook.
            }
          }
          setDeleting(null);
        }}
        confirmText={t("expenses.delete")}
        cancelText={t("expenses.cancel")}
        variant="danger"
      />
    </>
  );
}

export default ExpenseSavedViewsMenu;

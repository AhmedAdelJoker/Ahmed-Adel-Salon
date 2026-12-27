import { useState } from "react";
import { Bookmark, BookmarkPlus, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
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

import {
  useSavedViews,
  type SavedView,
} from "@/features/operational-reports/hooks/useSavedViews";

/**
 * Saved reports views: named per-user snapshots of the hub state
 * (range + hub view + inner tab), stored server-side.
 */
export function SavedViewsMenu({
  current,
  onApply,
  kind = "reports",
}: {
  current: Record<string, unknown>;
  onApply: (payload: Record<string, unknown>) => void;
  kind?: string;
}) {
  const { t } = useTranslation("owner");
  const { savedViews, saveView, deleteView, saving } = useSavedViews(kind);
  const [saveOpen, setSaveOpen] = useState(false);
  const [name, setName] = useState("");
  const [deleting, setDeleting] = useState<SavedView | null>(null);

  const submitSave = async () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    try {
      await saveView(trimmed, current);
    } catch {
      // `useSavedViews` already toasts the failure. Swallow the rejection so it
      // is not an unhandled promise, and keep the dialog open with the typed
      // name instead of closing on an error that never saved anything.
      return;
    }
    setSaveOpen(false);
    setName("");
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-10 gap-1.5 rounded-xl border-line px-3 text-[11px] font-black"
            aria-label={t("opRep.savedViews.label")}
          >
            <Bookmark size={14} aria-hidden="true" />
            {t("opRep.savedViews.label")}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-56 rounded-2xl">
          {savedViews.length === 0 ? (
            <DropdownMenuItem disabled>{t("opRep.savedViews.empty")}</DropdownMenuItem>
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
                  aria-label={t("opRep.savedViews.deleteTitle")}
                  title={t("opRep.savedViews.deleteTitle")}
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
            {t("opRep.savedViews.saveCurrent")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={saveOpen} onOpenChange={setSaveOpen}>
        <DialogContent className="rounded-3xl">
          <DialogHeader>
            <DialogTitle>{t("opRep.savedViews.saveCurrent")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="saved-view-name">{t("opRep.savedViews.nameLabel")}</Label>
            <Input
              id="saved-view-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void submitSave();
              }}
              placeholder={t("opRep.savedViews.namePlaceholder")}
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
              {t("common:actions.cancel")}
            </Button>
            <Button
              type="button"
              onClick={() => void submitSave()}
              disabled={saving || !name.trim()}
              className="rounded-xl"
            >
              {t("opRep.savedViews.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t("opRep.savedViews.deleteTitle")}
        description={t("opRep.savedViews.deleteDesc")}
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await deleteView(deleting.id);
          } catch {
            // Same policy as saving: the hook toasts, the dialog stays open.
            return;
          }
          setDeleting(null);
        }}
      />
    </>
  );
}

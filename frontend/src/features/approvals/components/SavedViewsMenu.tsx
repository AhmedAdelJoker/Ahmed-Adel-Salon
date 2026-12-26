import { useCallback, useEffect, useState } from "react";
import type { TFunction } from "i18next";
import { BookmarkPlus, Trash2 } from "lucide-react";
import { toast } from "react-hot-toast";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import api from "@/services/api";
import { getApiErrorMessage } from "@/lib/core/utils";
import type { QueueSort } from "@/features/approvals/useApprovalQueues";
import type { QueueId } from "@/features/approvals/types";

export interface ApprovalViewPayload {
  tab?: QueueId;
  q?: string;
  sort?: QueueSort;
  overdue?: boolean;
}

interface SavedView {
  id: number;
  name: string;
  payload: Record<string, unknown>;
}

interface SavedViewsMenuProps {
  current: ApprovalViewPayload;
  onApply: (view: ApprovalViewPayload) => void;
  t: TFunction;
}

const CONTROL =
  "h-12 max-w-[10rem] cursor-pointer rounded-xl border border-line/40 bg-bg-main/50 px-3 text-xs font-bold text-content outline-none transition-colors focus-visible:border-accent/40 focus-visible:ring-4 focus-visible:ring-accent/5";

/**
 * Named approval filter sets, stored per user through the generic
 * `/saved-views` store (kind `approvals`). The payload is the page's own
 * filter state; the backend only guarantees ownership and naming.
 */
export function SavedViewsMenu({ current, onApply, t }: SavedViewsMenuProps) {
  const [views, setViews] = useState<SavedView[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.get("/saved-views", { params: { kind: "approvals" } });
      setViews((res?.data ?? []) as SavedView[]);
    } catch {
      // An empty menu is harmless; save/delete report their own errors.
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const apply = (value: string) => {
    setSelectedId(value);
    const view = views.find((entry) => String(entry.id) === value);
    if (view) onApply((view.payload ?? {}) as ApprovalViewPayload);
  };

  const save = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      await api.post("/saved-views", {
        kind: "approvals",
        name: name.trim(),
        payload: current,
      });
      toast.success(t("approvals.viewSaved"));
      setDialogOpen(false);
      setName("");
      await load();
    } catch (error) {
      toast.error(getApiErrorMessage(error, t("approvals.viewSaveFailed")));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!selectedId) return;
    setBusy(true);
    try {
      await api.delete(`/saved-views/${selectedId}`);
      setSelectedId("");
      toast.success(t("approvals.viewDeleted"));
      await load();
    } catch (error) {
      toast.error(getApiErrorMessage(error, t("approvals.viewDeleteFailed")));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <select
        value={selectedId}
        onChange={(event) => apply(event.target.value)}
        aria-label={t("approvals.savedViews")}
        className={CONTROL}
      >
        <option value="">{t("approvals.savedViews")}</option>
        {views.map((view) => (
          <option key={view.id} value={view.id}>
            {view.name}
          </option>
        ))}
      </select>

      <Button
        variant="outline"
        size="icon"
        className="h-12 w-12 min-h-0 shrink-0"
        onClick={() => setDialogOpen(true)}
        aria-label={t("approvals.saveView")}
        title={t("approvals.saveView")}
      >
        <BookmarkPlus size={16} aria-hidden="true" />
      </Button>

      {selectedId && (
        <Button
          variant="ghost"
          size="icon"
          className="h-12 w-12 min-h-0 shrink-0 text-danger"
          onClick={() => void remove()}
          disabled={busy}
          aria-label={t("approvals.deleteView")}
          title={t("approvals.deleteView")}
        >
          <Trash2 size={16} aria-hidden="true" />
        </Button>
      )}

      <Dialog open={dialogOpen} onOpenChange={(open) => !busy && setDialogOpen(open)}>
        <DialogContent className="max-w-md rounded-2xl">
          <DialogHeader className="text-start">
            <DialogTitle className="text-lg font-extrabold">
              {t("approvals.saveViewTitle")}
            </DialogTitle>
          </DialogHeader>
          <div className="px-5 py-5 sm:px-8">
            <label htmlFor="saved-view-name" className="mb-1.5 block text-sm font-bold text-content">
              {t("approvals.viewName")}
            </label>
            <Input
              id="saved-view-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={t("approvals.viewNamePlaceholder")}
              maxLength={120}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void save();
                }
              }}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={busy}>
              {t("approvals.btnCancel")}
            </Button>
            <Button onClick={() => void save()} loading={busy} disabled={!name.trim()}>
              {t("approvals.saveView")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

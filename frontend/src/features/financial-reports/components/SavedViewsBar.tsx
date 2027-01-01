import { useState } from "react";
import { Bookmark, BookmarkCheck, Trash2, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/core/utils";
import type { FinancialSavedView } from "@/features/financial-reports/api/savedViews";

export interface SavedViewsBarProps {
  views: FinancialSavedView[];
  loading: boolean;
  saving: boolean;
  onApply: (view: FinancialSavedView) => void;
  onSave: (name: string) => void;
  onDelete: (id: string) => void;
}

/**
 * Saved-view picker for the financial page: save the current tab+period
 * under a name, re-apply or delete later. Server-backed per user (the
 * generic /saved-views store), so views follow the owner across devices.
 */
export function SavedViewsBar({ views, loading, saving, onApply, onSave, onDelete }: SavedViewsBarProps) {
  const { t } = useTranslation("owner");
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");

  const submitSave = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    onSave(trimmed);
    setName("");
  };

  return (
    <div className="print:hidden">
      <Button
        type="button"
        variant="outline"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="min-h-10 gap-2 rounded-xl px-3.5 text-label-sm font-bold"
      >
        <Bookmark size={15} aria-hidden />
        {t("finRep.savedViews.title")}
        {views.length > 0 && (
          <span className="rounded-full bg-accent/10 px-1.5 py-0.5 text-[11px] font-black tabular-nums text-accent">
            {views.length}
          </span>
        )}
      </Button>

      {open && (
        <div className="mt-3 rounded-2xl border border-line bg-raised p-3 shadow-soft sm:p-4">
          <div className="flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor="financial-view-name">
              {t("finRep.savedViews.namePlaceholder")}
            </label>
            <input
              id="financial-view-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") submitSave();
              }}
              placeholder={t("finRep.savedViews.namePlaceholder")}
              maxLength={120}
              className="h-11 min-w-0 flex-1 rounded-xl border border-line bg-sunken/40 px-3 text-sm font-semibold text-content outline-none focus:border-accent focus:ring-2 focus:ring-accent/20 sm:max-w-xs"
            />
            <Button onClick={submitSave} loading={saving} disabled={!name.trim()} className="min-h-11 gap-2 rounded-xl px-4 text-label-sm font-bold">
              <BookmarkCheck size={15} aria-hidden /> {t("finRep.savedViews.save")}
            </Button>
            <Button type="button" variant="ghost" size="icon" onClick={() => setOpen(false)} aria-label={t("finFeat.drill.close")} className="h-11 w-11 rounded-xl">
              <X size={16} aria-hidden />
            </Button>
          </div>

          <div className="mt-3">
            {loading ? (
              <p className="py-2 text-label-sm font-medium text-content-secondary" role="status">
                {t("finRep.savedViews.loading")}
              </p>
            ) : views.length === 0 ? (
              <p className="py-2 text-label-sm font-medium text-content-secondary">{t("finRep.savedViews.empty")}</p>
            ) : (
              <ul className="flex flex-wrap gap-2">
                {views.map((view) => (
                  <li
                    key={view.id}
                    className={cn(
                      "flex items-center gap-1 rounded-xl border border-line bg-sunken/50 ps-1",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => onApply(view)}
                      className="focus-ring flex min-h-10 flex-col items-start justify-center rounded-lg px-2.5 py-1 text-start"
                      title={t("finRep.savedViews.apply", { from: view.from, to: view.to })}
                    >
                      <span className="max-w-44 truncate text-xs font-bold text-content">{view.name}</span>
                      <span className="text-[11px] font-medium tabular-nums text-content-tertiary" dir="ltr">
                        {view.from} – {view.to}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDelete(view.id)}
                      aria-label={t("finRep.savedViews.deleteAria", { name: view.name })}
                      className="focus-ring flex h-10 w-9 items-center justify-center rounded-lg text-danger transition-colors hover:bg-danger-bg"
                    >
                      <Trash2 size={14} aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default SavedViewsBar;

import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/**
 * Global keyboard-shortcut reference (`?` anywhere, or the header button).
 * Sections follow the current surface: global keys always, plus the POS,
 * appointments/schedule and reception keys on their own pages. The keys
 * themselves live in each page's hook (single source); this dialog only
 * documents them in one discoverable place.
 */
export default function ShortcutsHelp() {
  const { t } = useTranslation("common");
  const location = useLocation();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "?" || event.ctrlKey || event.metaKey || event.altKey)
        return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      setOpen(true);
    };
    const handleCustomOpen = () => setOpen(true);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("open-shortcuts-help", handleCustomOpen);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("open-shortcuts-help", handleCustomOpen);
    };
  }, []);

  const path = location.pathname;
  const sections: { title: string; rows: [string, string][] }[] = [
    {
      title: t("shortcuts.globalSection"),
      rows: [
        ["Ctrl + K", t("shortcuts.palette")],
        ["?", t("shortcuts.help")],
      ],
    },
  ];
  if (path.startsWith("/pos")) {
    sections.push({
      title: t("shortcuts.posSection"),
      rows: [
        ["Ctrl + Enter", t("shortcuts.posCheckout")],
        ["F2", t("shortcuts.posSearch")],
        ["F3", t("shortcuts.posCustomer")],
        ["F4", t("shortcuts.posPhone")],
        ["F8", t("shortcuts.posCheckout")],
        ["F9", t("shortcuts.posHold")],
        ["F10", t("shortcuts.posHeld")],
        ["Barcode", t("shortcuts.posBarcode")],
      ],
    });
  }
  if (
    path.startsWith("/appointments") ||
    path.startsWith("/bookings") ||
    path.startsWith("/schedule")
  ) {
    sections.push({
      title: t("shortcuts.appointmentsSection"),
      rows: [
        ["← / →", t("shortcuts.navDays")],
        ["T", t("shortcuts.today")],
        ["D / W / V", `${t("shortcuts.dayView")} / ${t("shortcuts.weekView")} / ${t("shortcuts.listView")}`],
        ["L", t("shortcuts.agenda")],
        ["N", t("shortcuts.newBooking")],
        ["/", t("shortcuts.searchFocus")],
        ["J / K", t("shortcuts.cardNav")],
        ["Enter", t("shortcuts.openDetails")],
        ["E", t("shortcuts.editFocused")],
        ["X", t("shortcuts.selectFocused")],
        ["F", t("shortcuts.focusFilters")],
      ],
    });
  }
  if (path.startsWith("/reception-board")) {
    sections.push({
      title: t("shortcuts.receptionSection"),
      rows: [
        ["Enter", t("shortcuts.editCard")],
        ["Tab", t("shortcuts.moveCard")],
      ],
    });
  }
  if (path.startsWith("/barber")) {
    // Literal Arabic label: locale files are out of scope for this change.
    sections.push({
      title: "لوحة الحلاق",
      rows: [
        ["Enter / Space", "بدء الخدمة للعميل المركّز من صف الانتظار"],
      ],
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-md rounded-3xl">
        <DialogHeader>
          <DialogTitle>{t("shortcuts.title")}</DialogTitle>
          <DialogDescription className="sr-only">
            {t("shortcuts.title")}
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] space-y-4 overflow-y-auto">
          {sections.map((section) => (
            <section key={section.title}>
              <h3 className="mb-1.5 text-[11px] font-black text-content-secondary">
                {section.title}
              </h3>
              <div className="divide-y divide-line/60 rounded-2xl border border-line/60">
                {section.rows.map(([keys, label]) => (
                  <div
                    key={keys}
                    className="flex items-center justify-between gap-4 px-3 py-2"
                  >
                    <span className="text-xs font-bold text-content">{label}</span>
                    <kbd className="shrink-0 rounded-md border border-line/60 bg-sunken px-2 py-0.5 text-[11px] font-black tabular-nums text-content-secondary">
                      {keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

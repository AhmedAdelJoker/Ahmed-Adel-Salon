import {
  Activity,
  CalendarClock,
  CreditCard,
  LayoutGrid,
  LayoutList,
  Plus,
  Users,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/context/AuthContext";
import { useBookings } from "@/features/bookings/state/BookingsContext";
import { canUsePOS, canWriteBookings } from "@/features/bookings/utils/board";
import WaitlistPanel from "@/features/bookings/components/WaitlistPanel";

/**
 * Header actions. Booking/navigation state comes from the BookingsContext;
 * only the URL-driven surface view (list ⇄ timeline) stays a prop, because
 * it lives in the page's search params, not in the bookings store.
 */
export default function BookingsHeaderActions({
  surfaceView = "list",
  onSurfaceViewChange,
}: {
  surfaceView?: string;
  onSurfaceViewChange?: (v: string) => void;
}) {
  const { viewMode, setViewMode, navigate, openCreate } = useBookings();
  const { t } = useTranslation("bookings");
  const { user } = useAuth();
  // Barber/accountant roles can open this page but the write endpoints (and
  // the POS route) refuse them; do not offer the actions at all (APPT-19).
  const canWrite = canWriteBookings(user?.role);
  const canOpenPOS = canUsePOS(user?.role);
  return (
    <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full sm:w-auto overflow-x-auto no-scrollbar pb-1">
      <Button
        variant="outline"
        onClick={() => navigate("/reception-board")}
        className="h-10 sm:h-11 px-3 text-xs font-bold shadow-sm flex items-center gap-1.5 shrink-0"
        title={t("header.goReceptionAria")}
      >
        <Users size={16} className="text-accent shrink-0" />
        <span className="whitespace-nowrap">{t("header.reception")}</span>
      </Button>

      {canOpenPOS && (
        <Button
          variant="outline"
          onClick={() => navigate("/pos")}
          className="h-10 sm:h-11 px-3 text-xs font-bold shadow-sm flex items-center gap-1.5 shrink-0"
          title={t("header.goPosAria")}
        >
          <CreditCard size={16} className="text-success shrink-0" />
          <span className="whitespace-nowrap">{t("header.pos")}</span>
        </Button>
      )}

      {canWrite && <WaitlistPanel />}

      {surfaceView === "list" && (
        <Button
          variant={(viewMode === "board" ? "default" : "outline") as any}
          onClick={() => setViewMode(viewMode === "grid" ? "board" : "grid")}
          aria-pressed={viewMode === "board"}
          className="h-10 sm:h-11 px-3 sm:px-4 text-xs font-bold shadow-sm flex items-center gap-2 shrink-0"
        >
          {viewMode === "grid" ? (
            <LayoutGrid size={16} />
          ) : (
            <Activity size={16} />
          )}
          <span className="whitespace-nowrap">
            {viewMode === "grid"
              ? t("header.viewBoard")
              : t("header.viewGrid")}
          </span>
        </Button>
      )}

      {/* Unified appointments surfaces: list/board ⇄ timeline (one page,
          ?view= synced — the old /schedule route redirects here). */}
      {onSurfaceViewChange && (
        <div
          role="group"
          aria-label={t("views.groupLabel")}
          className="flex items-center gap-1 rounded-xl border border-line bg-sunken/50 p-1 shrink-0"
        >
          <Button
            variant={surfaceView === "list" ? "primary" : "ghost"}
            onClick={() => onSurfaceViewChange("list")}
            aria-pressed={surfaceView === "list"}
            className="h-8 px-3 text-xs font-bold flex items-center gap-1.5"
          >
            <LayoutList size={15} />
            <span className="whitespace-nowrap">{t("views.list")}</span>
          </Button>
          <Button
            variant={surfaceView === "timeline" ? "primary" : "ghost"}
            onClick={() => onSurfaceViewChange("timeline")}
            aria-pressed={surfaceView === "timeline"}
            className="h-8 px-3 text-xs font-bold flex items-center gap-1.5"
          >
            <CalendarClock size={15} />
            <span className="whitespace-nowrap">{t("views.timeline")}</span>
          </Button>
        </div>
      )}

      {canWrite && (
        <Button
          onClick={() => openCreate()}
          className="h-10 sm:h-11 px-5 sm:px-8 text-xs font-bold shadow-accent flex items-center gap-2 shrink-0"
        >
          <Plus size={18} />
          <span className="whitespace-nowrap">{t("header.newBooking")}</span>
        </Button>
      )}
    </div>
  );
}

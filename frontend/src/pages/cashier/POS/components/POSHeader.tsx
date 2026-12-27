import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Activity,
  CalendarClock,
  Clock3,
  History,
  Layers,
  Pause,
  ShoppingBag,
  Store,
  Wifi,
  WifiOff,
  Zap,
} from "lucide-react";
import { usePOS } from "@/features/pos";
import { isOpenShiftStatus } from "@/features/pos/utils";
import { useSalon } from "@/context/SalonContext";
import { useIntlLocale } from "@/hooks/useAppLocale";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/core/utils";
import ShiftSidebar from "@/pages/cashier/POS/components/ShiftSidebar";
import HeldSalesDialog from "@/pages/cashier/POS/components/HeldSalesDialog";
import RecentInvoicesDialog from "@/pages/cashier/POS/components/RecentInvoicesDialog";
import OfflineQueueDialog from "@/pages/cashier/POS/components/OfflineQueueDialog";

interface POSHeaderProps {
  isOffline: boolean;
  pendingCount: number;
  /** Mobile only: bring the catalogue into view once a sale starts. */
  onSaleStarted?: () => void;
}

/**
 * The POS shell header.
 *
 * It owns the three things that are true for the whole screen rather than for
 * one column: which kind of sale is running, whether the shift is open, and
 * whether the station is online. The shift controls used to occupy a permanent
 * column; they now live behind one button in a dialog, which gives the
 * session queue the full right-hand column back.
 */
const POSHeader = ({
  isOffline,
  pendingCount,
  onSaleStarted,
}: POSHeaderProps) => {
  const { t } = useTranslation("pos");
  const locale = useIntlLocale();
  const { settings } = useSalon();
  const {
    saleMode,
    startSaleMode,
    startQuickSale,
    resetPOS,
    currentShift,
    shiftLoading,
    cart,
    heldSales,
    holdCurrentSale,
  } = usePOS();
  const [shiftDialogOpen, setShiftDialogOpen] = useState(false);
  const [heldDialogOpen, setHeldDialogOpen] = useState(false);
  const [recentDialogOpen, setRecentDialogOpen] = useState(false);
  const [offlineDialogOpen, setOfflineDialogOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);

  // F10 (wired in the POS page keyboard handler) opens the held-sales list.
  useEffect(() => {
    const openHeld = () => setHeldDialogOpen(true);
    window.addEventListener("pos:held-sales-open", openHeld);
    return () => window.removeEventListener("pos:held-sales-open", openHeld);
  }, []);

  const hasOpenShift = isOpenShiftStatus(currentShift);
  // There are only two ways to sell now: load a reception session (services)
  // or start the product-only manual sale. No quick/walk-in service sale.
  const activeMode = saleMode === "products" ? "products" : "sessions";

  const modes = [
    { id: "sessions" as const, icon: CalendarClock, label: t("header.modes.sessions") },
    { id: "products" as const, icon: ShoppingBag, label: t("header.modes.products") },
  ];

  const handleMode = (mode: "sessions" | "products") => {
    if (mode === "sessions") {
      // Park a sale in progress instead of dropping it silently.
      if (saleMode !== "idle") resetPOS({ silent: true, park: true });
      return;
    }
    if (saleMode === mode) return;
    startSaleMode(mode);
    onSaleStarted?.();
  };

  const brandName =
    settings?.salon_name || settings?.salonName || t("receipt.default_shop");
  const shiftLabel = shiftLoading
    ? t("header.shift_checking")
    : hasOpenShift
      ? t("shift_sidebar.status_open")
      : t("shift_sidebar.status_closed");

  return (
    <div className="mx-2 shrink-0 rounded-2xl border border-line/60 bg-raised px-2.5 py-2 shadow-sm lg:mx-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent">
            <Store size={18} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            {/* The app shell renders the single page <h1> with the route
                title; repeating "نقطة البيع" here showed it twice. */}
            <p className="truncate text-label-sm font-black text-content-secondary">
              {brandName}
            </p>
          </div>
        </div>

        <div
          className="order-3 flex w-full items-center gap-1 overflow-x-auto rounded-xl border border-line/50 bg-sunken/40 p-1 no-scrollbar lg:order-none lg:w-auto"
          role="group"
          aria-label={t("header.mode_label")}
        >
          {modes.map((mode) => {
            const isActive = activeMode === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                aria-pressed={isActive}
                aria-label={mode.label}
                onClick={() => handleMode(mode.id)}
                className={cn(
                  "flex min-w-0 flex-1 h-12 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-[11px] font-bold transition-colors touch-target lg:flex-none",
                  isActive
                    ? "bg-raised text-accent shadow-sm"
                    : "text-content-secondary hover:text-content",
                )}
              >
                <mode.icon size={14} aria-hidden="true" />
                {mode.label}
                {mode.id === "sessions" && saleMode === "session" && (
                  <>
                    <span
                      className="h-1.5 w-1.5 rounded-full bg-accent"
                      aria-hidden="true"
                    />
                    <span className="sr-only">
                      {t("header.session_badge")}
                    </span>
                  </>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <Badge
            variant={isOffline ? "warning" : "success"}
            size="sm"
            className="hidden gap-1 sm:inline-flex"
          >
            {isOffline ? (
              <WifiOff size={13} aria-hidden="true" />
            ) : (
              <Wifi size={13} aria-hidden="true" />
            )}
            {isOffline ? t("header.offline") : t("header.online")}
          </Badge>

          {pendingCount > 0 && (
            <button
              type="button"
              onClick={() => setOfflineDialogOpen(true)}
              aria-haspopup="dialog"
              aria-expanded={offlineDialogOpen}
              aria-label={t("offline_queue.title")}
              className="touch-target inline-flex items-center gap-1 rounded-lg border border-warning/30 bg-warning/10 px-2 py-1 text-label-sm font-black tabular-nums text-warning transition-colors hover:bg-warning/15"
            >
              {t("header.queued", { count: pendingCount })}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              startQuickSale();
              onSaleStarted?.();
            }}
            aria-label={t("quick_sale.cta")}
            className="flex items-center gap-1.5 rounded-lg bg-accent px-2.5 py-2 text-label-sm font-black text-primary-foreground shadow-sm transition-colors hover:bg-accent-strong touch-target"
          >
            <Zap size={13} aria-hidden="true" />
            <span className="hidden sm:inline">{t("quick_sale.cta")}</span>
          </button>

          <button
            type="button"
            onClick={() => holdCurrentSale()}
            disabled={cart.length === 0}
            aria-label={t("held.title")}
            className="flex items-center gap-1.5 rounded-lg border border-line/60 bg-raised px-2.5 py-2 text-label-sm font-black text-content shadow-sm transition-colors hover:border-accent/40 hover:text-accent disabled:cursor-not-allowed disabled:opacity-40 touch-target"
          >
            <Pause size={13} aria-hidden="true" />
            <span className="hidden sm:inline">{t("held.hold_cta")}</span>
          </button>

          <button
            type="button"
            onClick={() => setHeldDialogOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={heldDialogOpen}
            aria-label={t("held.title")}
            className="relative flex items-center gap-1.5 rounded-lg border border-line/60 bg-raised px-2.5 py-2 text-label-sm font-black text-content shadow-sm transition-colors hover:border-accent/40 hover:text-accent touch-target"
          >
            <Layers size={13} aria-hidden="true" />
            <span className="hidden sm:inline">{t("held.title")}</span>
            {heldSales.length > 0 && (
              <span className="absolute -top-1 -end-1 inline-flex min-w-5 items-center justify-center rounded-full bg-accent px-1.5 py-0.5 text-label-sm font-black tabular-nums text-primary-foreground">
                {heldSales.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setRecentDialogOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={recentDialogOpen}
            aria-label={t("recent.title")}
            className="flex items-center gap-1.5 rounded-lg border border-line/60 bg-raised px-2.5 py-2 text-label-sm font-black text-content shadow-sm transition-colors hover:border-accent/40 hover:text-accent touch-target"
          >
            <History size={13} aria-hidden="true" />
            <span className="hidden sm:inline">{t("recent.title")}</span>
          </button>

          <button
            type="button"
            onClick={() => setShiftDialogOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={shiftDialogOpen}
            className={cn(
              "flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-label-sm font-black transition-colors touch-target",
              hasOpenShift
                ? "border-success/25 bg-success/10 text-success hover:bg-success/15"
                : "border-warning/30 bg-warning/10 text-warning hover:bg-warning/15",
            )}
          >
            <Activity size={13} aria-hidden="true" />
            <span>{t("header.shift")}</span>
            <span
              className={cn(
                "h-1.5 w-1.5 rounded-full",
                hasOpenShift ? "bg-success" : "bg-warning",
              )}
              aria-hidden="true"
            />
            <span className="hidden sm:inline">{shiftLabel}</span>
          </button>

          <time
            dateTime={now.toISOString()}
            aria-label={t("header.clock")}
            className="hidden items-center gap-1 rounded-lg bg-sunken/50 px-2 py-2 text-label-sm font-black tabular-nums text-content-secondary md:flex"
          >
            <Clock3 size={12} aria-hidden="true" />
            {now.toLocaleTimeString(locale, {
              hour: "2-digit",
              minute: "2-digit",
              hour12: true,
            })}
          </time>
        </div>
      </div>

      <Dialog open={shiftDialogOpen} onOpenChange={setShiftDialogOpen}>
        <DialogContent
          className="max-h-[min(90dvh,48rem)] w-[min(96vw,34rem)] max-w-xl p-0"
          aria-describedby="pos-shift-dialog-description"
        >
          <DialogHeader className="text-start">
            <DialogTitle>{t("header.shift_dialog_title")}</DialogTitle>
            <DialogDescription id="pos-shift-dialog-description">
              {t("header.shift_dialog_desc")}
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
            <ShiftSidebar />
          </div>
        </DialogContent>
      </Dialog>

      <HeldSalesDialog open={heldDialogOpen} onOpenChange={setHeldDialogOpen} />
      <RecentInvoicesDialog open={recentDialogOpen} onOpenChange={setRecentDialogOpen} />
      <OfflineQueueDialog open={offlineDialogOpen} onOpenChange={setOfflineDialogOpen} />
    </div>
  );
};

export default POSHeader;

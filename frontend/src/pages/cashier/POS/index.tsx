import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router-dom";
import {
  POSProvider,
  usePOS,
  usePOSCatalog,
  usePOSQueue,
} from "@/pages/cashier/POS/POSContext";
import SessionsQueue from "@/pages/cashier/POS/components/SessionsQueue";
import ItemSelection from "@/pages/cashier/POS/components/ItemSelection";
import CheckoutBar from "@/pages/cashier/POS/components/CheckoutBar";
import POSHeader from "@/pages/cashier/POS/components/POSHeader";
import SuccessOverlay from "@/pages/cashier/POS/components/SuccessOverlay";
import ManagerApprovalModal from "@/pages/cashier/POS/components/ManagerApprovalModal";
import POSBottomNav from "@/pages/cashier/POS/components/POSBottomNav";
import { cn } from "@/lib/core/utils";
import { toast } from "react-hot-toast";
import { Card } from "@/components/ui/card";
import { CalendarClock, RefreshCw, UploadCloud, WifiOff } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ErrorState } from "@/components/shared/AsyncState";
import InlineNotice from "@/components/shared/InlineNotice";
import { PageShell } from "@/components/shared/PageShell";
import { useOfflineSync } from "@/lib/offline/useOfflineSync";
import { useBarcodeScanner } from "@/features/pos/hooks/useBarcodeScanner";
import { findScannableItem } from "@/features/pos/domain/barcode";
import { shouldIgnorePOSShortcut } from "@/features/pos/utils";
import type { ID } from "@/types/common";
import type { AppointmentServiceRecord } from "@/features/pos/types";

/**
 * Navigation state `/bookings` passes with `handleTransferToPOS`. A booking
 * that arrives here must land as a prepared session — cart, customer and
 * barber pre-filled — not as a plain route change.
 */
interface BookingHandoffState {
  bookingId?: ID;
  customerId?: ID;
  barberId?: ID;
  services?: AppointmentServiceRecord[];
}

const POSLayout = () => {
  const { t } = useTranslation("pos");
  const { loading, catalogError, products, productOffers, addToCart } = usePOSCatalog();
  const { readyAppointments, readyAppointmentsError, loadSession } =
    usePOSQueue();
  const {
    cart,
    shiftError,
    saleMode,
    startSaleMode,
    startQuickSale,
    loadCustomerById,
    holdCurrentSale,
  } = usePOS();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileView, setMobileView] = useState("ops"); // "ops" | "items" | "cart"
  const [sessionsDrawerOpen, setSessionsDrawerOpen] = useState(false);

  // Offline money-safety: LAN/server down keeps the till alive — invoices are
  // queued locally under their idempotency key and auto-replayed on reconnect.
  const { isOffline, pendingCount, replaying, replay } = useOfflineSync();

  const handoff = (location.state ?? null) as BookingHandoffState | null;
  const handoffBookingId = handoff?.bookingId ?? null;
  const consumedHandoff = useRef(false);

  // Mobile follows the sale: a loaded session lands on the cart, a product
  // sale lands on the catalogue, finishing/resetting returns to the queue.
  useEffect(() => {
    if (saleMode === "idle") setMobileView("ops");
    else if (saleMode === "session") setMobileView("cart");
    else if (saleMode === "products") setMobileView("items");
  }, [saleMode]);

  // Direct selling grid on open: the till lands on the product catalogue
  // immediately (the old promo start panel is gone; offers live in the
  // catalogue's offers tab). Runs once — returning to the sessions tab
  // afterwards must not bounce back into products.
  const autoStartedProducts = useRef(false);
  useEffect(() => {
    if (loading || autoStartedProducts.current) return;
    if (saleMode !== "idle" || handoffBookingId || handoff?.customerId) return;
    autoStartedProducts.current = true;
    startSaleMode("products", { silent: true });
  }, [loading, saleMode, handoffBookingId, handoff?.customerId, startSaleMode]);

  // Customer-file handoff ("sell to this customer" from /customers/:id):
  // start a quick walk-in sale with that customer preloaded.
  const consumedCustomerHandoff = useRef(false);
  useEffect(() => {
    const customerId = handoff?.customerId;
    if (loading || !customerId || handoffBookingId || consumedCustomerHandoff.current) return;
    consumedCustomerHandoff.current = true;
    startQuickSale();
    loadCustomerById(customerId);
    setMobileView("items");
    navigate("/pos", { replace: true, state: null });
  }, [loading, handoff?.customerId, handoffBookingId, startQuickSale, loadCustomerById, navigate]);

  // Consume the `/bookings` handoff once the catalogue has loaded (the barber
  // list arrives in phase 1), then clear the navigation state so a browser
  // refresh does not re-apply it.
  useEffect(() => {
    if (loading || !handoffBookingId || consumedHandoff.current) return;
    consumedHandoff.current = true;

    const services = handoff?.services ?? [];
    loadSession(
      {
        id: handoffBookingId,
        barber_id: handoff?.barberId ?? "",
        customer_id: handoff?.customerId ?? null,
        services,
      },
      { notify: false },
    );

    if (services.length > 0) {
      toast.success(t("logic.handoff_loaded"));
    } else {
      toast(t("logic.handoff_no_services"), { icon: "⚠️" });
    }
    setMobileView("cart");
    navigate("/pos", { replace: true, state: null });
  }, [loading, handoffBookingId, handoff, loadSession, navigate, t]);

  // Hardware barcode scanners: a fast burst ending in Enter resolves a
  // SKU/barcode from the loaded catalogue straight into the cart.
  const handleScan = React.useCallback(
    (code: string) => {
      const match = findScannableItem(products, productOffers, code);
      if (!match) {
        toast.error(t("barcode.not_found", { code }));
        return;
      }
      addToCart(match.item, match.kind);
    },
    [products, productOffers, addToCart, t],
  );
  useBarcodeScanner(handleScan, !loading);

  // Keyboard-first till operation:
  //   Ctrl+Enter checkout · F2 catalogue search · F3 customer name ·
  //   F4 customer phone · F8 checkout · F9 hold sale · F10 held sales
  useEffect(() => {
    const focusById = (id: string) => {
      const el = document.getElementById(id) as HTMLElement | null;
      if (!el) return;
      el.focus();
      if (el instanceof HTMLInputElement) el.select();
    };
    const clickCheckout = () => {
      const checkoutBtn = document.querySelector(
        'button[data-pos-checkout="true"]',
      ) as HTMLButtonElement | null;
      if (checkoutBtn && !checkoutBtn.disabled) checkoutBtn.click();
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      // A dialog owns the keyboard while it is open (focus trap), and money
      // keys must not fire while a field is focused: F8 behind the approval
      // dialog used to click the hidden checkout button.
      if (shouldIgnorePOSShortcut(event)) return;
      if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
        event.preventDefault();
        clickCheckout();
        return;
      }
      switch (event.key) {
        case "F2":
          event.preventDefault();
          focusById("pos-catalog-search");
          break;
        case "F3":
          event.preventDefault();
          focusById("pos-customer-name");
          break;
        case "F4":
          event.preventDefault();
          focusById("pos-customer-phone");
          break;
        case "F8":
          event.preventDefault();
          clickCheckout();
          break;
        case "F9":
          event.preventDefault();
          holdCurrentSale();
          break;
        case "F10":
          event.preventDefault();
          window.dispatchEvent(new Event("pos:held-sales-open"));
          break;
        default:
          break;
      }
      // Escape intentionally does nothing here: Radix dialogs close it
      // themselves, and no custom selection-clearing is wired.
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [holdCurrentSale]);

  if (loading) {
    return (
      <PageShell fixed className="flex h-[60vh] items-center justify-center">
        <div className="flex flex-col items-center gap-4 text-accent">
          <RefreshCw className="h-10 w-10 animate-spin" />
          <p className="text-sm font-bold text-content-secondary">
            {t("boot.activating")}
          </p>
        </div>
      </PageShell>
    );
  }

  // A dead catalogue means the till has nothing to sell, so block rather than
  // present an empty grid the cashier could mistake for a stocked-but-quiet day.
  if (catalogError) {
    return (
      <PageShell fixed className="flex h-[60vh] items-center justify-center">
        <div className="w-full p-4">
          <ErrorState
            title={t("boot.load_failed_title")}
            message={catalogError}
            onRetry={() => window.location.reload()}
          />
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell fixed>
      {/* Success Overlay & Modals */}
      <SuccessOverlay />
      <ManagerApprovalModal />

      <POSHeader
        isOffline={isOffline}
        pendingCount={pendingCount}
        onSaleStarted={() => setMobileView("items")}
      />

      {/* Load failures that must not be mistaken for "nothing to do". */}
      {(shiftError || readyAppointmentsError) && (
        <div className="px-2 lg:px-0">
          <InlineNotice tone="error">
            {shiftError ?? readyAppointmentsError}
          </InlineNotice>
        </div>
      )}

      {/* Offline banner: queued invoices + auto-replay on reconnect. */}
      {(isOffline || pendingCount > 0) && (
        <div className="px-2 lg:px-0">
          <InlineNotice tone="warning">
            <div className="flex min-w-0 items-center justify-between gap-3">
              <span className="flex min-w-0 items-start gap-2">
                <WifiOff size={16} className="mt-0.5 shrink-0" />
                <span className="min-w-0">
                  {isOffline
                    ? t("offline.offline")
                    : t("offline.pending", { count: pendingCount })}
                </span>
              </span>
              {pendingCount > 0 && (
                <button
                  type="button"
                  onClick={() => void replay()}
                  disabled={replaying || isOffline}
                  className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-warning/30 bg-sunken px-3 text-[11px] font-black transition-all hover:bg-sunken/70 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {replaying ? (
                    <RefreshCw size={13} className="animate-spin" />
                  ) : (
                    <UploadCloud size={13} />
                  )}
                  {t("offline.send_now")}
                </button>
              )}
            </div>
          </InlineNotice>
        </div>
      )}

      {/* Sessions drawer trigger — tablet (lg) only: on xl the queue is a
          permanent column, on mobile it is the "ops" bottom-nav panel. */}
      <div className="hidden px-2 pt-1 lg:px-0 xl:hidden">
        <button
          type="button"
          onClick={() => setSessionsDrawerOpen(true)}
          className="inline-flex h-10 items-center gap-2 rounded-xl border border-line/60 bg-raised px-3 text-xs font-black text-content shadow-sm transition-colors hover:border-accent/40"
        >
          <CalendarClock size={15} aria-hidden="true" className="text-accent" />
          {t("sessions.title")}
          {readyAppointments.length > 0 && (
            <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-accent px-1.5 py-0.5 text-[11px] font-black tabular-nums text-primary-foreground">
              {readyAppointments.length}
            </span>
          )}
        </button>
      </div>

      {/* Layout: mobile = one panel via bottom nav (ops = sessions queue);
          lg = catalogue | cart with sessions in the drawer above; xl =
          sessions | catalogue | cart. */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-hidden px-2 pb-2 lg:grid-cols-[1fr_1.3fr] lg:px-0 lg:pb-0 xl:grid-cols-[minmax(18rem,0.9fr)_minmax(28rem,2.1fr)_minmax(21rem,1.3fr)]">
        {/* Right column: the reception queue (mobile ops panel + xl column). */}
        <aside
          aria-label={t("sessions.title")}
          className={cn(
            "min-h-0 overflow-hidden",
            mobileView === "ops" ? "block" : "hidden",
            "lg:hidden xl:block",
          )}
        >
          <Card className="flex h-full min-h-0 flex-col overflow-hidden border-line/60 bg-raised p-3 shadow-sm">
            <SessionsQueue />
          </Card>
        </aside>

        {/* Middle column: the selling catalogue, always directly visible. */}
        <section
          className={cn(
            "min-h-0 overflow-hidden",
            mobileView === "items" ? "block" : "hidden",
            "lg:block",
          )}
        >
          <Card className="flex h-full min-h-0 flex-col overflow-hidden border-line/60 bg-raised p-3 shadow-sm">
            <ItemSelection />
          </Card>
        </section>

        {/* Left column: buyer, cart, payment. */}
        <aside
          aria-label={t("cart.title")}
          className={cn(
            "min-h-0 overflow-hidden",
            mobileView === "cart" ? "block" : "hidden",
            "lg:block",
          )}
        >
          <CheckoutBar />
        </aside>
      </div>

      {/* Tablet sessions drawer */}
      <Dialog open={sessionsDrawerOpen} onOpenChange={setSessionsDrawerOpen}>
        <DialogContent className="max-h-[min(92dvh,48rem)] w-[min(94vw,26rem)] p-3">
          <DialogHeader className="text-start">
            <DialogTitle>{t("sessions.title")}</DialogTitle>
          </DialogHeader>
          <div className="min-h-0 overflow-y-auto">
            <SessionsQueue />
          </div>
        </DialogContent>
      </Dialog>

      {/* Mobile Bottom Navigation (POS-specific 3-tab) */}
      <POSBottomNav
        activeView={mobileView}
        setActiveView={setMobileView}
        cartLength={cart.length}
        readyAppointmentsLength={readyAppointments.length}
      />
    </PageShell>
  );
};

export default function POS() {
  return (
    <POSProvider>
      <POSLayout />
    </POSProvider>
  );
}

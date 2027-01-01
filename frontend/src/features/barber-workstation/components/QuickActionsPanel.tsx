import { Button } from "@/components/ui/button";
import { allowedTransitions } from "@/lib/barberStatus";
import {
  CheckCircle,
  XCircle,
  Timer,
  DollarSign,
  Zap,
  Target,
  Wallet,
} from "lucide-react";

interface QuickActionsPanelProps {
  elapsedTime: number;
  /** Base service amount as the server reports it. */
  appointmentTotalAmount?: number | null;
  /** The tip the barber typed in the completion dialog. */
  tipAmount: string;
  formatTime: (seconds: number) => string;
  formatCurrency: (value: unknown) => string;
  onComplete: () => void;
  onCancel: () => void;
  /** The appointment's real status, so actions can respect the transition table. */
  status?: string | null;
}

export const QuickActionsPanel = ({
  elapsedTime,
  appointmentTotalAmount,
  tipAmount,
  formatTime,
  formatCurrency,
  onComplete,
  onCancel,
  status,
}: QuickActionsPanelProps) => {
  /**
   * These two buttons were rendered unconditionally.
   *
   * `onComplete` commits `ready_for_payment`, which is a *terminal* status: the
   * backend's transition table gives it no outgoing moves. So on an appointment
   * that was already finished -- one the cashier had already taken payment for,
   * or one this barber had completed and then re-opened -- the button still
   * rendered, still opened the tip dialog, collected a tip amount, and then the
   * write was rejected with 409. The barber typed a number, clicked confirm,
   * and nothing happened.
   *
   * Gating on the same table the API enforces means the control is only
   * offered when it will actually work.
   */
  const canComplete = allowedTransitions(status).includes("ready_for_payment");
  const canCancel = allowedTransitions(status).includes("cancelled");

  const tip = Number(tipAmount) || 0;

  return (
    <div className="space-y-4">
      {/* Quick Stats */}
      <div className="rounded-2xl border border-line bg-white p-4 shadow-soft">
        <h3 className="text-sm font-black text-content mb-3 flex items-center gap-2">
          <Target size={16} className="text-accent" /> ملخص سريع
        </h3>
        <div className="space-y-3">
          <div className="flex items-center justify-between p-3 rounded-xl bg-sunken/50">
            <div className="flex items-center gap-2">
              <div className="h-8 w-8 rounded-lg bg-accent/10 flex items-center justify-center">
                <Timer size={16} className="text-accent" />
              </div>
              <span className="text-sm font-bold text-content">
                مدة الخدمة
              </span>
            </div>
            <span className="font-mono text-lg font-black text-accent">
              {formatTime(elapsedTime)}
            </span>
          </div>
          {/*
            The "المنتجات" row used to count a list nothing ever saved, and the
            "الإجمالي المتوقع" added it on top of the service price -- a total
            that reached the completion dialog and no invoice. Removed rather
            than left to imply a discount that does not exist.
          */}
          {tip > 0 && (
            <div className="flex items-center justify-between p-3 rounded-xl bg-sunken/50">
              <div className="flex items-center gap-2">
                <div className="h-8 w-8 rounded-lg bg-warning/10 flex items-center justify-center">
                  <Wallet size={16} className="text-warning" />
                </div>
                <span className="text-sm font-bold text-content">البقشيش</span>
              </div>
              <span className="font-mono text-lg font-black text-warning">
                {formatCurrency(tip)}
              </span>
            </div>
          )}
          <div className="flex items-center justify-between p-3 rounded-xl bg-sunken/50">
            <div className="flex items-center gap-2">
              <div className="h-8 w-8 rounded-lg bg-success/10 flex items-center justify-center">
                <DollarSign size={16} className="text-success" />
              </div>
              <span className="text-sm font-bold text-content">
                قيمة الخدمة
              </span>
            </div>
            <span className="font-mono text-lg font-black text-success">
              {appointmentTotalAmount
                ? formatCurrency(appointmentTotalAmount)
                : "---"}
            </span>
          </div>
        </div>
      </div>

      {/* Actions */}
      <div className="rounded-2xl border border-line bg-white p-4 shadow-soft">
        <h3 className="text-sm font-black text-content mb-3 flex items-center gap-2">
          <Zap size={16} className="text-accent" /> إجراءات سريعة
        </h3>
        <div className="space-y-2">
          {canComplete && (
            <Button
              className="w-full h-11 rounded-xl"
              onClick={onComplete}
            >
              <CheckCircle size={16} className="ms-1.5" /> إنهاء الخدمة
            </Button>
          )}
          {canCancel && (
            <Button
              variant="outline"
              className="w-full h-11 rounded-xl"
              onClick={onCancel}
            >
              <XCircle size={16} className="ms-1.5" /> إلغاء الخدمة
            </Button>
          )}
          {!canComplete && !canCancel && (
            <p className="text-[11px] font-bold text-content-secondary text-center py-2">
              {status === "ready_for_payment"
                ? "تم إنهاء الخدمة — بانتظار الدفع"
                : "لا توجد إجراءات متاحة على هذا الحجز"}
            </p>
          )}
        </div>
      </div>

      {/*
        The station-settings card ("صوت التنبيهات / الاهتزاز عند الانتهاء /
        الحفظ التلقائي للملاحظات") is gone: none of the three did what it
        said. Nothing plays a sound, nothing vibrates, and the notes textarea
        they referenced was never persisted anywhere. A switch that promises
        "auto-save" over a field no endpoint stores is the kind of lie this
        audit exists to remove.
      */}
    </div>
  );
};
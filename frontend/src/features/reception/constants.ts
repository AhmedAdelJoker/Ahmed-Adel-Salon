/** Reception feature: board columns (single frontend source for stages). */
import { Clock, Scissors, Sparkles, Wallet } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { BoardColumnKey } from "@/features/reception/types";

export interface BoardColumnTheme {
  text: string;
  headerBg: string;
  border: string;
  iconBg: string;
  count: string;
  dot: string;
  dropRing: string;
}

/**
 * Above this many cards in one column, the column switches to windowed
 * rendering (TanStack Virtual) so only the visible rows mount. A normal
 * salon day stays well below this, so the simple path remains the default;
 * the threshold keeps very busy multi-branch days scrollable.
 */
export const BOARD_VIRTUALIZE_THRESHOLD = 100;

export interface BoardColumnDef {
  key: BoardColumnKey;
  /** Fallback title used when the i18n key has no translation. */
  title: string;
  desc: string;
  icon: LucideIcon;
  statuses: string[];
  targetStatus: string;
  theme: BoardColumnTheme;
}

/**
 * Soft status surfaces (bg-*-bg + text-*-content) instead of solid status
 * fills: white/dark text on `bg-warning`/`bg-success` measured 1.6:1–1.8:1
 * in the dark theme, far below WCAG AA. The solid colour survives only as
 * the 3px top bar (`dot`), which carries no text.
 */
export const COLUMNS: BoardColumnDef[] = [
  {
    key: "waiting",
    title: "قائمة الانتظار",
    desc: "بانتظار دورهم أو تأكيد حضورهم",
    icon: Clock,
    statuses: ["waiting", "pending", "confirmed"],
    targetStatus: "waiting",
    theme: {
      text: "text-warning-content",
      headerBg: "bg-warning-bg",
      border: "border-warning-line",
      iconBg:
        "bg-white dark:bg-white/10 text-warning-content border border-warning-line",
      count:
        "bg-white/70 dark:bg-white/10 text-warning-content border border-warning-line",
      dot: "bg-warning",
      dropRing: "ring-warning/40",
    },
  },
  {
    key: "in_service",
    title: "قيد الخدمة",
    desc: "عملاء يتلقون خدماتهم حالياً",
    icon: Scissors,
    statuses: ["in_progress"],
    targetStatus: "in_progress",
    theme: {
      text: "text-accent",
      headerBg: "bg-accent-soft",
      border: "border-accent-soft",
      iconBg:
        "bg-white dark:bg-white/10 text-accent border border-accent-soft",
      count:
        "bg-white/70 dark:bg-white/10 text-accent border border-accent-soft",
      dot: "bg-accent",
      dropRing: "ring-accent/40",
    },
  },
  {
    key: "review",
    title: "المراجعة المالية",
    desc: "بانتظار مراجعة الفاتورة النهائية",
    icon: Sparkles,
    statuses: ["completed"],
    targetStatus: "completed",
    theme: {
      text: "text-success-content",
      headerBg: "bg-success-bg",
      border: "border-success-line",
      iconBg:
        "bg-white dark:bg-white/10 text-success-content border border-success-line",
      count:
        "bg-white/70 dark:bg-white/10 text-success-content border border-success-line",
      dot: "bg-success",
      dropRing: "ring-success/40",
    },
  },
  {
    key: "cashier",
    title: "صندوق الدفع",
    desc: "بانتظار العميل عند الكاشير",
    icon: Wallet,
    statuses: ["ready_for_payment"],
    targetStatus: "ready_for_payment",
    theme: {
      text: "text-info-content",
      headerBg: "bg-info-bg",
      border: "border-info-line",
      iconBg:
        "bg-white dark:bg-white/10 text-info-content border border-info-line",
      count:
        "bg-white/70 dark:bg-white/10 text-info-content border border-info-line",
      dot: "bg-info",
      dropRing: "ring-info/40",
    },
  },
];

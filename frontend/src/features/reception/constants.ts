/** Reception feature: board columns (moved from ReceptionBoard page). */
import { Clock, Scissors, Sparkles, Wallet } from "lucide-react";

export const COLUMNS = [
  {
    key: "waiting",
    title: "قائمة الانتظار",
    desc: "بانتظار دورهم أو تأكيد حضورهم",
    icon: Clock,
    statuses: ["waiting", "pending", "confirmed"],
    targetStatus: "waiting",
    theme: {
      text: "text-warning",
      headerBg: "bg-warning",
      border: "border-warning-line",
      iconBg:
        "bg-white text-warning dark:bg-white/5 border border-warning-line",
      count: "bg-warning text-white shadow-sm shadow-warning/30",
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
      text: "text-indigo-600 dark:text-indigo-400",
      headerBg: "bg-indigo-50 dark:bg-indigo-500/10",
      border: "border-indigo-200 dark:border-indigo-500/20",
      iconBg:
        "bg-white text-indigo-500 dark:bg-white/5 dark:text-indigo-400 border border-indigo-200/60 dark:border-indigo-500/20",
      count: "bg-indigo-500 text-white shadow-sm shadow-indigo-500/30",
      dot: "bg-indigo-500",
      dropRing: "ring-indigo-500/40",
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
      text: "text-success",
      headerBg: "bg-success",
      border: "border-success-line",
      iconBg:
        "bg-white text-success dark:bg-white/5 border border-success-line",
      count: "bg-success text-white shadow-sm shadow-success/30",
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
      text: "text-sky-600 dark:text-sky-400",
      headerBg: "bg-sky-50 dark:bg-sky-500/10",
      border: "border-sky-200 dark:border-sky-500/20",
      iconBg:
        "bg-white text-sky-500 dark:bg-white/5 dark:text-sky-400 border border-sky-200/60 dark:border-sky-500/20",
      count: "bg-sky-500 text-white shadow-sm shadow-sky-500/30",
      dot: "bg-sky-500",
      dropRing: "ring-sky-500/40",
    },
  },
];

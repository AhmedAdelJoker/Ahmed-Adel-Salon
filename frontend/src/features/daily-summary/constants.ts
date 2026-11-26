import { Clock, Receipt, ShoppingBag, BarChart3 } from "lucide-react";

export const DAILY_SUMMARY_LINKS = [
  {
    label: "dailyFeature.links.shifts",
    desc: "dailyFeature.links.shiftsDesc",
    href: "/pos",
    icon: Clock,
    iconBg: "bg-accent/10 text-content-accent border border-accent/15",
  },
  {
    label: "dailyFeature.links.invoices",
    desc: "dailyFeature.links.invoicesDesc",
    href: "/invoices",
    icon: Receipt,
    iconBg: "bg-success-bg text-success-content border border-success-line",
  },
  {
    label: "dailyFeature.links.expenses",
    desc: "dailyFeature.links.expensesDesc",
    href: "/expenses",
    icon: ShoppingBag,
    iconBg: "bg-warning-bg text-warning-content border border-warning-line",
  },
  {
    label: "dailyFeature.links.financial",
    desc: "dailyFeature.links.financialDesc",
    href: "/owner/financial",
    icon: BarChart3,
    iconBg: "bg-info-bg text-info-content border border-info-line",
  },
];

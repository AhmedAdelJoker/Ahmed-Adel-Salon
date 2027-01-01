import { Boxes, Coins, PlusCircle, Users, Zap } from "lucide-react";
import type { LucideIcon } from "lucide-react";

export interface QuickAction {
  /** i18n keys in the `dashboards` namespace (`cashier.quickActions.*`). */
  titleKey: string;
  descKey: string;
  icon: LucideIcon;
  link: string;
  variant: string;
}

export const quickActions: QuickAction[] = [
  {
    titleKey: "cashier.quickActions.posTitle",
    descKey: "cashier.quickActions.posDesc",
    icon: Zap,
    link: "/pos",
    variant: "primary",
  },
  {
    titleKey: "cashier.quickActions.newBookingTitle",
    descKey: "cashier.quickActions.newBookingDesc",
    icon: PlusCircle,
    link: "/bookings",
    variant: "info",
  },
  {
    titleKey: "cashier.quickActions.customersTitle",
    descKey: "cashier.quickActions.customersDesc",
    icon: Users,
    link: "/customers",
    variant: "success",
  },
  {
    titleKey: "cashier.quickActions.inventoryTitle",
    descKey: "cashier.quickActions.inventoryDesc",
    icon: Boxes,
    link: "/inventory",
    variant: "warning",
  },
  {
    titleKey: "cashier.quickActions.expensesTitle",
    descKey: "cashier.quickActions.expensesDesc",
    icon: Coins,
    link: "/expenses",
    variant: "danger",
  },
];

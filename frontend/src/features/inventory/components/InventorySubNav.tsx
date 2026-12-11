import { Database, Gift, History } from "lucide-react";
import { NavLink } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/core/utils";

const ITEMS = [
  { to: "/inventory", key: "inventory.navInventory", icon: Database, end: true },
  { to: "/inventory/bundles", key: "inventory.navBundles", icon: Gift, end: false },
  { to: "/inventory/archive", key: "inventory.navArchive", icon: History, end: false },
] as const;

/**
 * The one navigation rail shared by the three inventory surfaces.
 *
 * Before this existed each page hand-rolled its own way back to the others
 * (header buttons, a ghost back button, or nothing), so the section read as
 * three unrelated screens. The rail makes the relationship explicit without
 * spending a header action on it.
 */
export function InventorySubNav() {
  const { t } = useTranslation("owner");

  return (
    <nav
      aria-label={t("inventory.title")}
      className="flex gap-1 overflow-x-auto rounded-2xl border border-line bg-raised p-1 shadow-soft"
    >
      {ITEMS.map(({ to, key, icon: Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          className={({ isActive }) =>
            cn(
              "inline-flex min-h-11 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 text-sm font-bold transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
              isActive
                ? "bg-accent-600 text-white shadow-sm"
                : "text-content-secondary hover:bg-sunken hover:text-content",
            )
          }
        >
          <Icon size={16} aria-hidden />
          {t(key)}
        </NavLink>
      ))}
    </nav>
  );
}

export default InventorySubNav;

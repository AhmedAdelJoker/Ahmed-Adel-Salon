import { Activity, BarChart3, FileBarChart2, Users } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/core/utils";

const TABS = [
  { href: "/owner/reports", key: "navOps", icon: Activity },
  { href: "/owner/financial", key: "navFinance", icon: BarChart3 },
  { href: "/owner/employee-reports", key: "navEmployees", icon: Users },
] as const;

/** One navigation strip shared by every report surface — the pages stay
 *  separate (different jobs) but behave as one workspace. */
export function ReportsNav() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { t } = useTranslation("owner");
  return (
    <nav
      aria-label={t("reportsHub.navAria")}
      className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card/80 p-1.5 shadow-sm print:hidden"
    >
      <span className="hidden items-center gap-1.5 px-3 text-[10px] font-black uppercase tracking-widest text-muted sm:flex">
        <FileBarChart2 size={13} className="text-primary" /> {t("reportsHub.label")}
      </span>
      {TABS.map((tab) => {
        const Icon = tab.icon;
        const active = pathname === tab.href;
        return (
          <button
            key={tab.href}
            type="button"
            onClick={() => navigate(tab.href)}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex h-10 flex-1 items-center justify-center gap-2 rounded-xl px-4 text-xs font-black transition-all sm:flex-none",
              active
                ? "bg-primary text-primary-foreground shadow-premium"
                : "text-muted hover:bg-soft hover:text-main",
            )}
          >
            <Icon size={15} /> {t(`reportsHub.${tab.key}`)}
          </button>
        );
      })}
    </nav>
  );
}

export default ReportsNav;

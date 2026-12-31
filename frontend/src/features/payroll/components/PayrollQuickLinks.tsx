import { ChevronRight, Wallet } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { PremiumCard } from "@/components/shared/PremiumUI";
import { PAYROLL_CARD_SURFACE } from "@/features/payroll/payrollSurface";
import { cn } from "@/lib/core/utils";

export interface PayrollSystemLink {
  label: string;
  icon: LucideIcon;
  desc: string;
  color: string;
  href: string;
  badge: string;
}

export interface PayrollQuickLinksProps {
  links: PayrollSystemLink[];
  onShowAdvances: () => void;
  navigate: (to: string) => void;
}

/**
 * The compact quick-links navigation strip. Presentational - the page passes
 * the systemLinks, the advances handler and navigate. The deep-link branch
 * (`#advances` -> onShowAdvances, else navigate) moves verbatim (PYR-005
 * split; payroll convention: internal useTranslation).
 */
export function PayrollQuickLinks({ links, onShowAdvances, navigate }: PayrollQuickLinksProps) {
  const { t } = useTranslation("owner");
  return (
    <PremiumCard noPadding className={`${PAYROLL_CARD_SURFACE} overflow-hidden`} animate={false}>
      <div className="flex flex-col gap-3 p-4 sm:p-5">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-inset text-content-accent">
            <Wallet size={13} aria-hidden />
          </span>
          <h2 className="text-[11px] font-black uppercase tracking-[0.16em] text-content-tertiary">
            {t("payroll.linkTitle")}
          </h2>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {links.map((link) => (
            <button
              key={link.label}
              type="button"
              onClick={() => {
                if (link.href.includes("#advances")) onShowAdvances();
                else navigate(link.href);
              }}
              className="group flex min-w-0 items-center gap-3 rounded-2xl border border-line bg-sunken/40 px-3 py-2.5 text-start transition-all hover:-translate-y-0.5 hover:border-line-accent hover:bg-raised hover:shadow-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/60 motion-reduce:transform-none motion-reduce:transition-none"
            >
              <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white shadow-soft dark:text-zinc-950", link.color)}>
                <link.icon size={15} aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 text-[11px] font-black text-content">
                  <span className="truncate">{link.label}</span>
                  <span className="shrink-0 rounded-full border border-line bg-raised px-1.5 py-px tabular-nums text-[11px] font-black text-content-secondary">
                    {link.badge}
                  </span>
                </span>
                <span className="mt-0.5 block truncate text-[11px] font-bold text-content-tertiary">{link.desc}</span>
              </span>
              <ChevronRight
                size={14}
                aria-hidden
                className="shrink-0 text-content-tertiary transition-transform duration-200 group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5 motion-reduce:transition-none"
              />
            </button>
          ))}
        </div>
      </div>
    </PremiumCard>
  );
}

export default PayrollQuickLinks;
import { RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { SkeletonCard } from "@/components/shared/PremiumUI";

/**
 * The Payroll loading skeleton (early-return state). Pure presentational - no
 * props; the page renders this while `showLoading` (!periodSynced). Mirrors the
 * loaded layout so content landing does not shift the page (PYR-005 split;
 * payroll convention: internal useTranslation, data/callbacks via props).
 */
export function PayrollSkeleton() {
  const { t } = useTranslation("owner");
  return (
    <div className="erp-page-container space-y-6 pb-10" role="status" aria-busy="true" aria-live="polite" aria-label={t("payroll.auditing")}>
      <div className="flex flex-col items-center gap-3 py-10">
        <span className="relative flex h-14 w-14 items-center justify-center rounded-2xl border border-line-accent bg-accent-soft text-content-accent shadow-soft">
          <RefreshCw className="h-6 w-6 animate-spin motion-reduce:animate-none" aria-hidden />
        </span>
        <p className="text-[11px] font-black uppercase tracking-[0.28em] text-content-tertiary">{t("payroll.auditing")}</p>
      </div>
      <SkeletonCard variant="content" className="h-72 rounded-3xl" />
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <SkeletonCard variant="content" className="h-80 rounded-3xl xl:col-span-7" />
        <SkeletonCard variant="content" className="h-80 rounded-3xl xl:col-span-5" />
      </div>
      <SkeletonCard variant="content" className="h-64 rounded-3xl" />
    </div>
  );
}

export default PayrollSkeleton;
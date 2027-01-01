import { useQuery } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import { Badge } from "@/components/ui/badge";
import api from "@/services/api";
import type { DataQualityPayload } from "@/features/operational-reports/apiTypes";

/**
 * Where each hygiene counter is actually fixed.
 *
 * Only checks whose destination is reachable by every role that can open the
 * reports page are linked (invoices/expenses/payroll all are); the others
 * stay plain counters rather than sending someone to a 403.
 */
const CHECK_LINKS: Record<string, string> = {
  unattributed_invoices: "/invoices",
  stale_drafts: "/invoices",
  expenses_missing_business_date: "/expenses",
  unpaid_past_payroll: "/owner/payroll",
};

/**
 * Data-hygiene strip: renders only when the server reports issues, and
 * fails silently (a broken diagnostics call must never break the report
 * itself). Counts come from GET /reports/data-quality.
 *
 * Cached for a minute by React Query: the checks are COUNTs over the whole
 * database and change far slower than the page polls.
 */
export function DataQualityStrip() {
  const { t } = useTranslation("owner");
  const { data } = useQuery({
    queryKey: ["reports-data-quality"],
    queryFn: async () => (await api.get("/reports/data-quality")).data as DataQualityPayload,
    staleTime: 60_000,
    retry: false,
  });

  if (!data || !data.total_issues) return null;
  const active = data.checks.filter((check) => check.count > 0);
  if (!active.length) return null;

  return (
    <section
      id="report-data-quality"
      aria-label={t("opRep.dq.title")}
      className="scroll-mt-24 rounded-2xl border border-warning-line bg-warning-bg px-4 py-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <AlertTriangle size={15} className="text-warning-content" aria-hidden="true" />
        <h2 className="text-sm font-bold text-warning-content">{t("opRep.dq.title")}</h2>
        <Badge variant="outline" size="sm" className="border-warning-line bg-raised text-[11px] tabular-nums text-warning-content">
          {t("opRep.dq.total", { count: data.total_issues })}
        </Badge>
      </div>
      <ul className="mt-2 flex flex-wrap gap-1.5">
        {active.map((check) => {
          const href = CHECK_LINKS[check.key];
          const pill =
            "inline-flex items-center gap-1.5 rounded-full border border-warning-line bg-raised px-2.5 py-1 text-[11px] font-semibold text-content-secondary";
          const content = (
            <>
              {t(`opRep.dq.${check.key}`)}
              <bdi dir="ltr" className="font-black tabular-nums text-content">
                {check.count}
              </bdi>
            </>
          );
          return (
            <li key={check.key}>
              {href ? (
                <Link
                  to={href}
                  className={`${pill} transition-colors hover:border-accent/50 hover:text-content`}
                >
                  {content}
                </Link>
              ) : (
                <span className={pill}>{content}</span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

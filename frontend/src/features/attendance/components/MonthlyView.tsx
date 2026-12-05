import { BarChart3, Receipt } from "lucide-react";
import { EmployeeAvatar } from "@/components/shared/EmployeeAvatar";
import { Pagination, createPaginationState } from "@/components/shared/Pagination";
import { TABLE_PAGE_SIZE, usePagedRows } from "@/lib/ui/tablePagination";
import { TableCard } from "@/components/shared/TableCard";
import type { AttendanceRecord } from "@/features/attendance/types";
import { type TranslateFn } from "@/features/attendance/utils/attendance";
import { formatEmployeeMoney } from "@/features/hr/utils/helpers";

export default function MonthlyView({
  processedData,
  t,
  locale = "ar-EG",
  language,
}: {
  processedData: AttendanceRecord[];
  t: TranslateFn;
  locale?: string;
  language?: string;
}) {
  const rows = Array.isArray(processedData) ? processedData : [];
  const { pageRows, page, setPage, total } = usePagedRows(rows, TABLE_PAGE_SIZE);
  const penaltyOf = (r: AttendanceRecord) =>
    Number((r as any).payroll?.latePenalty ?? 0);
  const totals = rows.reduce<{ hours: number; overtime: number; late: number; penalty: number }>(
    (acc, r) => {
      acc.hours += Number(r.stats?.totalHours || 0);
      acc.overtime += Number(r.stats?.overtime || 0);
      acc.late += Number(r.stats?.lateMinutes || 0);
      acc.penalty += penaltyOf(r);
      return acc;
    },
    { hours: 0, overtime: 0, late: 0, penalty: 0 },
  );

  return (
    <div
      id="attendance-panel-analytics"
      role="tabpanel"
      aria-labelledby="attendance-tab-analytics"
    >
      <TableCard
        title={t("attendance.analyticsTitle")}
        description={t("attendance.analyticsHint")}
        count={rows.length}
        empty={rows.length === 0}
        emptyTitle={t("attendance.analyticsUnavailable")}
        emptyDescription={t("attendance.analyticsUnavailableHint")}
        footer={
          total > TABLE_PAGE_SIZE ? (
            <Pagination
              paginator={createPaginationState({
                page,
                size: TABLE_PAGE_SIZE,
                total,
              })}
              onPageChange={setPage}
              showSizeChanger={false}
              locale={locale.startsWith("ar") ? "ar" : "en"}
            />
          ) : undefined
        }
      >
        {rows.length > 0 && (
          <>
            <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4 sm:p-5">
              <div className="rounded-xl border border-line bg-muted/10 p-3">
                <p className="text-[11px] font-black uppercase tracking-wide text-content-secondary">{t("attendance.kpiHours")}</p>
                <p className="mt-1 text-2xl font-black tabular-nums text-content">{totals.hours.toFixed(1)}</p>
              </div>
              <div className="rounded-xl border border-line bg-muted/10 p-3">
                <p className="text-[11px] font-black uppercase tracking-wide text-content-secondary">{t("attendance.lateMinutes")}</p>
                <p className="mt-1 text-2xl font-black tabular-nums text-content">{Math.round(totals.late)}</p>
              </div>
              <div className="rounded-xl border border-line bg-muted/10 p-3">
                <p className="text-[11px] font-black uppercase tracking-wide text-content-secondary">{t("attendance.overtime")}</p>
                <p className="mt-1 text-2xl font-black tabular-nums text-content">{totals.overtime.toFixed(1)}</p>
              </div>
              <div className="rounded-xl border border-danger-soft bg-danger-soft p-3">
                <p className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wide text-danger">
                  <Receipt size={12} /> {t("attendance.kpiPenaltyTotal")}
                </p>
                <p className="mt-1 text-2xl font-black tabular-nums text-danger">
                  {formatEmployeeMoney(totals.penalty, locale, language)}
                </p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead>
                  <tr className="border-b border-line text-start text-[11px] font-black uppercase tracking-wide text-content-secondary">
                    <th className="px-2 py-2 text-start">{t("attendance.colEmployee")}</th>
                    <th className="px-2 py-2 text-start">{t("attendance.kpiHours")}</th>
                    <th className="px-2 py-2 text-start">{t("attendance.lateMinutes")}</th>
                    <th className="px-2 py-2 text-start">{t("attendance.overtime")}</th>
                    <th className="px-2 py-2 text-start">{t("attendance.colPenalty")}</th>
                    <th className="px-2 py-2 text-start">{t("attendance.score")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {pageRows.map((r) => (
                    <tr key={String(r.employee_id ?? r.id)}>
                      <td className="px-2 py-2">
                        <div className="flex items-center gap-2">
                          <EmployeeAvatar name={r.employee_name || r.full_name || "—"} size="xs" shape="circle" />
                          <span className="font-bold text-content">{r.employee_name || r.full_name || "—"}</span>
                        </div>
                      </td>
                      <td className="px-2 py-2 tabular-nums font-semibold">{Number(r.stats?.totalHours || 0).toFixed(1)}</td>
                      <td className="px-2 py-2 tabular-nums font-semibold">{Number(r.stats?.lateMinutes || 0)}</td>
                      <td className="px-2 py-2 tabular-nums font-semibold">{Number(r.stats?.overtime || 0).toFixed(1)}</td>
                      <td className="px-2 py-2 text-danger">
                        {penaltyOf(r) > 0 ? formatEmployeeMoney(penaltyOf(r), locale, language) : "—"}
                      </td>
                      <td className="px-2 py-2 font-semibold">{r.ai?.score != null ? `${r.ai.score}` : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </TableCard>
    </div>
  );
}

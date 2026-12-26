import { cn, formatMoneyExact } from "@/lib/core/utils";
import {
  getPaymentLabel,
  getTypeColor,
  getTypeLabel,
} from "@/features/cashbox/utils/cashboxHelpers";
import type { CashboxMonthMethodRow, CashboxMonthTypeRow } from "@/types/cashbox";

import type { Translator } from "./types";

export function LegendTable({
  title, hint, inRows, outRows, inTotal, outTotal, t, kind,
}: {
  title: string; hint: string;
  inRows: Array<CashboxMonthTypeRow | CashboxMonthMethodRow>;
  outRows: Array<CashboxMonthTypeRow | CashboxMonthMethodRow>;
  inTotal: number; outTotal: number; t: Translator; kind: "type" | "method";
}) {
  const labelFor = (row: CashboxMonthTypeRow | CashboxMonthMethodRow) =>
    kind === "type" ? getTypeLabel((row as CashboxMonthTypeRow).type, t) : getPaymentLabel((row as CashboxMonthMethodRow).method, t);
  const keyFor = (row: CashboxMonthTypeRow | CashboxMonthMethodRow) =>
    kind === "type" ? (row as CashboxMonthTypeRow).type : (row as CashboxMonthMethodRow).method;

  const renderRows = (rows: typeof inRows, total: number, tone: "success" | "danger") => {
    // Beyond the top 5, fold the tail into one explicit "Other" row instead
    // of silently dropping it — the percentages must still add up to 100%.
    const visible = rows.slice(0, 5);
    const tail = rows.slice(5);
    const displayRows: Array<{ key: string; label: string; value: number; count: number; color?: string }> = [
      ...visible.map((row, i) => ({
        key: keyFor(row),
        label: labelFor(row),
        value: row.value,
        count: row.count,
        color: kind === "type" ? getTypeColor((row as CashboxMonthTypeRow).type, i + (tone === "danger" ? 4 : 0)) : undefined,
      })),
      ...(tail.length
        ? [{
            key: "__other",
            label: t("cashbox.otherTypes"),
            value: tail.reduce((sum, row) => sum + row.value, 0),
            count: tail.reduce((sum, row) => sum + row.count, 0),
          }]
        : []),
    ];
    return rows.length ? (
      <ul className="space-y-1.5">
        {displayRows.map((row) => {
          const pct = total > 0 ? (row.value / total) * 100 : 0;
          const color = row.color;
          return (
            <li key={row.key} className="min-w-0">
              <div className="flex items-center justify-between gap-2 text-[11px] font-bold">
                <span className="min-w-0 truncate text-content">{row.label}</span>
                <span className="cb-money min-w-0 break-words text-end font-mono tabular-nums text-content-secondary" dir="ltr">{formatMoneyExact(row.value)}</span>
              </div>
              <div className="mt-1 h-1 overflow-hidden rounded-full bg-sunken" aria-hidden>
                <div className={cn("h-full rounded-full", !color && (tone === "success" ? "bg-success" : "bg-danger"))} style={{ width: `${Math.max(pct > 0 ? 2 : 0, pct)}%`, backgroundColor: color }} />
              </div>
            </li>
          );
        })}
      </ul>
    ) : <p className="py-3 text-center text-[11px] font-bold text-content-tertiary">{t("cashbox.monthlyEmpty")}</p>;
  };

  return (
    <div className="rounded-xl border border-line bg-raised p-4">
      <h3 className="text-body-sm font-black text-content">{title}</h3>
      <p className="mt-0.5 text-[11px] font-bold text-content-secondary">{hint}</p>
      <div className="mt-3 grid grid-cols-2 gap-4">
        <div>
          <p className="mb-2 text-[10px] font-black uppercase tracking-[0.12em] text-success-content">{t("cashbox.tabIn")}</p>
          {renderRows(inRows, inTotal, "success")}
        </div>
        <div>
          <p className="mb-2 text-[10px] font-black uppercase tracking-[0.12em] text-danger-content">{t("cashbox.tabOut")}</p>
          {renderRows(outRows, outTotal, "danger")}
        </div>
      </div>
    </div>
  );
}

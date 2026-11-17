import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Receipt, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import api from "@/services/api";
import { adaptList } from "@/services/apiAdapter";
import { formatCurrency, formatDate } from "@/lib/core/utils";
import { getIntlLocale } from "@/lib/format/locale";

interface EmployeeInvoice {
  id: number;
  invoice_no: string;
  created_at: string;
  total_amount: number;
  items?: Array<{ service_name?: string; name?: string; total_price?: number; quantity?: number }>;
}

export interface DrillEmployee {
  employee_id: number;
  employee_name: string;
  sales: number;
  invoice_count: number;
  service_count: number;
}

/** Read-only drill-down: the invoices behind an employee's report row.
 *  Uses the existing /invoices paged endpoint so no new backend surface is
 *  needed — the numbers stay consistent with the report that opened it. */
export function EmployeeInvoiceDialog({
  employee,
  fromDate,
  toDate,
  onClose,
}: {
  employee: DrillEmployee | null;
  fromDate: string;
  toDate: string;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation("owner");
  const locale = getIntlLocale(i18n.resolvedLanguage || i18n.language || "ar");
  const [rows, setRows] = useState<EmployeeInvoice[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!employee) return;
    let cancelled = false;
    setLoading(true);
    setError(false);
    api
      .get("/invoices", {
        params: { from_date: fromDate, to_date: toDate, limit: 1000 },
      })
      .then((res) => {
        const all = adaptList<EmployeeInvoice>(res);
        const mine = all.filter((inv: any) => Number(inv.barber_id) === Number(employee.employee_id));
        if (!cancelled) setRows(mine);
      })
      .catch(() => {
        if (!cancelled) {
          setRows([]);
          setError(true);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [employee, fromDate, toDate]);

  const total = rows.reduce((s, r) => s + Number(r.total_amount || 0), 0);

  return (
    <Dialog open={!!employee} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl rounded-2xl border-border bg-card p-0 shadow-premium">
        <DialogHeader className="border-b border-border/50 bg-gradient-to-br from-primary/10 to-card p-5 pb-4">
          <DialogTitle className="flex items-center gap-2 text-base font-black text-main">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground"><Receipt size={16} /></span>
            {t("reportsHub.drillTitle")}
          </DialogTitle>
          <DialogDescription className="text-[11px] font-bold text-muted">
            {t("reportsHub.drillSubtitle", { name: employee?.employee_name || "" })}
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center justify-between gap-3 border-b border-border/50 bg-soft/40 px-5 py-3">
          <p className="text-[11px] font-bold text-muted">
            {loading ? <span className="inline-flex items-center gap-2"><RefreshCw size={12} className="animate-spin" />…</span> : `${rows.length} ${t("empReports.csvInvoices") || ""}`}
          </p>
          <p className="text-sm font-black tabular-nums text-success">{formatCurrency(total)}</p>
        </div>

        <div className="max-h-[55vh] space-y-2 overflow-y-auto p-5">
          {error ? (
            <p className="py-10 text-center text-xs font-bold text-danger">{t("reportsHub.drillLoadFailed")}</p>
          ) : !loading && rows.length === 0 ? (
            <p className="py-10 text-center text-xs font-bold text-muted">{t("reportsHub.drillNoData")}</p>
          ) : (
            rows.map((inv) => (
              <div key={inv.id} className="rounded-xl border border-border bg-card p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-black text-main">{inv.invoice_no}</p>
                    <p className="text-[10px] font-bold text-muted">{formatDate(inv.created_at)}</p>
                  </div>
                  <span className="text-sm font-black tabular-nums text-success">{formatCurrency(inv.total_amount)}</span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {(inv.items || []).map((item, i) => (
                    <Badge key={i} variant="outline" className="rounded-full text-[9px] font-bold">
                      {item.service_name || item.name || "—"} × {item.quantity ?? 1}
                    </Badge>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

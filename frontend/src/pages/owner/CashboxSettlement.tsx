import { useState } from "react";
import { useTranslation } from "react-i18next";
import { formatCurrency } from "@/lib/core/utils";
import { useCashSettlement } from "@/hooks/useApi";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ChevronRight } from "lucide-react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
} from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { CashSettlementRead } from "@/features/daily-summary/types";
import { getDailySummaryLabels } from "@/features/daily-summary/labels";
import { todayKey } from "@/features/daily-summary/utils";

export function CashboxSettlement() {
  const { t, i18n } = useTranslation("owner");
  const isAr = i18n.resolvedLanguage?.startsWith("ar") ?? false;
  const labels = getDailySummaryLabels(isAr);
  const [date, setDate] = useState(todayKey());
  const [settleShiftId, setSettleShiftId] = useState<number | null>(null);
  const [settleAmount, setSettleAmount] = useState("");

  const { data, isLoading, isError, refetch } = useCashSettlement(date);
  const settlement: CashSettlementRead | undefined = data;

  const summary = settlement?.summary;
  const shifts = settlement?.shifts || [];

  const varianceColor = (v: number | string | null | undefined) => {
    const n = Number(v || 0);
    if (n > 0.01) return "text-destructive";
    if (n < -0.01) return "text-success";
    return "text-content-secondary";
  };
  const varianceLabel = (v: number | string | null | undefined) => {
    const n = Number(v || 0);
    if (n > 0.01) return labels.settlementShortage;
    if (n < -0.01) return labels.settlementOverage;
    return labels.settlementSettled;
  };

  if (isLoading) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <p className="text-content-tertiary">{labels.settlementTitle}</p>
      </div>
    );
  }
  if (isError) {
    return (
      <div className="flex min-h-[400px] flex-col items-center justify-center p-6 rounded-xl border border-dashed border-line bg-inset text-center">
        <p className="text-destructive font-semibold">{labels.settlementNoShifts}</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2 className="text-2xl font-bold text-content">{labels.settlementTitle}</h2>
          <p className="text-content-tertiary">{labels.settlementSubtitle}</p>
        </div>
        <div className="flex items-center gap-3">
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <Button onClick={() => void refetch()}>
            <ChevronRight size={16} className="ms-1.5" aria-hidden="true" />
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Card className="p-4">
          <CardHeader className="flex flex-row items-center justify-between py-0">
            <CardTitle className="text-sm font-medium">{labels.settlementExpected}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold tabular-nums text-content" dir="ltr">
              {formatCurrency(Number(summary?.total_expected || 0))}
            </p>
          </CardContent>
        </Card>
        <Card className="p-4">
          <CardHeader className="flex flex-row items-center justify-between py-0">
            <CardTitle className="text-sm font-medium">{labels.settlementActual}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold tabular-nums text-content" dir="ltr">
              {formatCurrency(Number(summary?.total_actual || 0))}
            </p>
          </CardContent>
        </Card>
        <Card className="p-4">
          <CardHeader className="flex flex-row items-center justify-between py-0">
            <CardTitle className="text-sm font-medium">{labels.settlementVariance}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className={`text-2xl font-bold tabular-nums ${varianceColor(summary?.total_variance)}`} dir="ltr">
              {formatCurrency(Number(summary?.total_variance || 0))}
            </p>
          </CardContent>
        </Card>
        <Card className="p-4">
          <CardHeader className="flex flex-row items-center justify-between py-0">
            <CardTitle className="text-sm font-medium">{labels.settlementNetFlow}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold tabular-nums text-content" dir="ltr">
              {formatCurrency(Number(summary?.net_flow || 0))}
            </p>
          </CardContent>
        </Card>
        <Card className="p-4">
          <CardHeader className="flex flex-row items-center justify-between py-0">
            <CardTitle className="text-sm font-medium">{labels.shiftDetailsTitle}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold tabular-nums text-content" dir="ltr">
              {summary?.shift_count ?? 0}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between py-4">
          <CardTitle className="text-lg font-bold">{labels.shiftDetailsTitle}</CardTitle>
          <Badge variant="outline">
            {summary?.settled_count ?? 0} {labels.settlementSettled} ·{" "}
            {summary?.shortage_count ?? 0} {labels.settlementShortage} ·{" "}
            {summary?.overage_count ?? 0} {labels.settlementOverage}
          </Badge>
        </CardHeader>
        <CardContent>
          {shifts.length === 0 ? (
            <p className="p-4 text-center text-content-tertiary">{labels.settlementNoShifts}</p>
          ) : (
            <Table>
              <TableHead>
                <TableRow>
                  <TableCell className="font-medium">{labels.settlementEmployee}</TableCell>
                  <TableCell className="font-medium">{labels.settlementOpened}</TableCell>
                  <TableCell className="font-medium">{labels.settlementClosed}</TableCell>
                  <TableCell className="font-medium text-right">{labels.settlementExpected}</TableCell>
                  <TableCell className="font-medium text-right">{labels.settlementActual}</TableCell>
                  <TableCell className="font-medium text-right">{labels.settlementVariance}</TableCell>
                  <TableCell className="font-medium">{labels.settlementStatus}</TableCell>
                  <TableCell className="font-medium text-right" />
                </TableRow>
              </TableHead>
              <TableBody>
                {shifts.map((shift) => (
                  <TableRow key={shift.id}>
                    <TableCell>
                      <div className="font-medium">{shift.user?.full_name || shift.user?.username || "—"}</div>
                    </TableCell>
                    <TableCell className="tabular-nums text-content-tertiary" dir="ltr">
                      {shift.opened_at ? new Date(shift.opened_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—"}
                    </TableCell>
                    <TableCell className="tabular-nums text-content-tertiary" dir="ltr">
                      {shift.closed_at ? new Date(shift.closed_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—"}
                    </TableCell>
                    <TableCell className="tabular-nums font-medium text-content-tertiary" dir="ltr">
                      {formatCurrency(Number(shift.expected_closing_cash || 0))}
                    </TableCell>
                    <TableCell className="tabular-nums font-medium text-content" dir="ltr">
                      {shift.actual_closing_cash != null ? formatCurrency(Number(shift.actual_closing_cash)) : "—"}
                    </TableCell>
                    <TableCell className={`tabular-nums font-bold ${varianceColor(shift.variance)}`} dir="ltr">
                      {shift.variance != null ? formatCurrency(Number(shift.variance)) : "—"}
                    </TableCell>
                    <TableCell>
                      <Badge variant={shift.is_settled ? "success" : "outline"}>
                        {varianceLabel(shift.variance)}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <button
                        onClick={() => {
                          setSettleShiftId(shift.id);
                          setSettleAmount(String(shift.expected_closing_cash || 0));
                        }}
                        className="text-xs font-medium text-accent underline underline-offset-4 hover:text-accent/80"
                        disabled={shift.is_settled}
                      >
                        {shift.is_settled ? labels.settlementSettled : labels.settlementSettleButton}
                      </button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {settleShiftId != null && (
        <Dialog open={true} onOpenChange={(open) => {
          if (!open) { setSettleShiftId(null); setSettleAmount(""); }
        }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{labels.settlementSettleButton}</DialogTitle>
              <DialogDescription>
                {labels.settlementCountedCash}:{" "}
                <span dir="ltr" className="font-mono">{settleAmount}</span>
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => { setSettleShiftId(null); setSettleAmount(""); }}>
                {labels.settlementConfirm || "إلغاء"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

export default CashboxSettlement;

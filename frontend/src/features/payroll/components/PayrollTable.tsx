import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertCircle,
  CalendarDays,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  LayoutGrid,
  List as ListIcon,
  Lock,
  MessageCircle,
  MoreVertical,
  Pencil,
  RefreshCw,
  Search,
  ShieldCheck,
  Square,
  Trash2,
  Wallet,
} from "lucide-react";

import { EmployeeAvatar } from "@/components/shared/EmployeeAvatar";
import { EmptyState } from "@/components/shared/EmptyState";
import { PremiumCard } from "@/components/shared/PremiumUI";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn, formatDate } from "@/lib/core/utils";
import { toNumber } from "@/features/payroll/hooks/usePayroll";
import { usePayrollMoney } from "@/features/payroll/hooks/usePayrollMoney";
import { PayrollStatusBadge } from "@/features/payroll/components/PayrollStatusBadge";
import { statusLabelKey } from "@/features/payroll/payrollStatus";
import { PAYROLL_CARD_SURFACE } from "@/features/payroll/payrollSurface";
import exportService from "@/services/exportService";
import type { EmployeeRecord } from "@/types/employee";
import type { PayData, PayrollRecord, PayrollSortKey, Period } from "@/types/payroll";

const STATUS_FILTERS = ["all", "draft", "calculated", "audited", "paid", "cancelled"] as const;
const PAYMENT_METHODS = ["cash", "card", "bank_transfer", "wallet", "instapay", "mada"] as const;

type PayrollTableProps = {
  rows: PayrollRecord[];
  employees: EmployeeRecord[];
  loading: boolean;
  searchTerm: string;
  setSearchTerm: React.Dispatch<React.SetStateAction<string>>;
  statusFilter: string;
  setStatusFilter: React.Dispatch<React.SetStateAction<string>>;
  viewMode: "table" | "grid";
  setViewMode: React.Dispatch<React.SetStateAction<"table" | "grid">>;
  sortKey: PayrollSortKey;
  setSortKey: React.Dispatch<React.SetStateAction<PayrollSortKey>>;
  sortDir: "asc" | "desc";
  setSortDir: React.Dispatch<React.SetStateAction<"asc" | "desc">>;
  selectedIds: Set<string>;
  selectableRows: PayrollRecord[];
  allSelected: boolean;
  toggleSelect: (id: string | number) => void;
  toggleSelectAll: () => void;
  payData: PayData;
  setPayData: React.Dispatch<React.SetStateAction<PayData>>;
  onRequestBulkPay: () => void;
  bulkPaying: boolean;
  openPayModal: (row: PayrollRecord) => void;
  openEditModal: (row: PayrollRecord) => void;
  setCancelId: React.Dispatch<React.SetStateAction<number | string | null>>;
  handleAudit: (id: number | string) => Promise<void>;
  auditingId: number | string | null;
  fetchExpectedNet: (empId: number | string) => Promise<void>;
  onSendWhatsApp?: (id: string | number) => void;
  onRecalculate: () => void;
  period: Period;
  totalCount: number;
  selectedTotal: number;
  canEditPayroll?: boolean;
};

export default function PayrollTable({
  rows,
  employees,
  loading,
  searchTerm,
  setSearchTerm,
  statusFilter,
  setStatusFilter,
  viewMode,
  setViewMode,
  sortKey,
  setSortKey,
  sortDir,
  setSortDir,
  selectedIds,
  selectableRows,
  allSelected,
  toggleSelect,
  toggleSelectAll,
  payData,
  setPayData,
  onRequestBulkPay,
  bulkPaying,
  openPayModal,
  openEditModal,
  setCancelId,
  handleAudit,
  auditingId,
  fetchExpectedNet,
  onSendWhatsApp,
  onRecalculate,
  period,
  totalCount,
  selectedTotal,
  canEditPayroll = true,
}: PayrollTableProps) {
  const { t } = useTranslation("owner");
  const money = usePayrollMoney();

  const employeeById = useMemo(() => {
    const map = new Map<string, EmployeeRecord>();
    for (const employee of employees) map.set(String(employee.id ?? employee.employee_id), employee);
    return map;
  }, [employees]);

  const changeSort = (key: PayrollSortKey, defaultDir: "asc" | "desc" = "desc") => {
    if (sortKey === key) {
      setSortDir((direction) => (direction === "asc" ? "desc" : "asc"));
      return;
    }
    setSortKey(key);
    setSortDir(defaultDir);
  };

  const resetFilters = () => {
    setSearchTerm("");
    setStatusFilter("all");
  };

  const filtersActive = searchTerm.trim().length > 0 || statusFilter !== "all";
  const periodText = `${t(`payroll.months.m${period.month}`)} ${period.year}`;

  return (
    <PremiumCard noPadding className={`${PAYROLL_CARD_SURFACE} min-w-0 overflow-hidden print:shadow-none`} animate={false}>
      <div className="flex flex-col gap-3 border-b border-line bg-sunken/50 p-4 sm:p-5">
        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
          <div className="min-w-0">
            <h2 className="flex flex-wrap items-center gap-2 text-lg font-black text-content">
              {t("payroll.tableTitle")}
              <Badge className="rounded-full bg-accent px-2.5 tabular-nums text-white">{totalCount}</Badge>
            </h2>
            <p className="mt-0.5 text-xs font-bold text-content-tertiary">
              {t("payroll.tableHint", {
                sortBy: t(`payroll.sort_${sortKey}`),
                dir: sortDir === "desc" ? "↓" : "↑",
              })}
            </p>
          </div>

          <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center lg:w-auto">
            <div className="relative min-w-0 flex-1 sm:w-64">
              <Search
                size={14}
                aria-hidden
                className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-content-tertiary"
              />
              <Input
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                placeholder={t("payroll.searchPlaceholderName")}
                aria-label={t("payroll.searchPlaceholderName")}
                className="h-9 rounded-xl border-line bg-raised pe-3 ps-9 text-sm font-bold"
              />
            </div>

            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger
                aria-label={t("payroll.statusFilterLabel")}
                className="h-9 w-full rounded-xl border-line bg-raised font-black sm:w-40"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STATUS_FILTERS.map((status) => (
                  <SelectItem key={status} value={status}>
                    {status === "all" ? t("payroll.statusAll") : t(`payroll.${statusLabelKey(status)}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <div className="flex shrink-0 rounded-2xl border border-line bg-sunken p-1">
              <button
                type="button"
                onClick={() => setViewMode("table")}
                className={cn(
                  "flex h-9 w-9 items-center justify-center rounded-xl transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/60",
                  viewMode === "table"
                    ? "border border-line bg-raised text-content shadow-soft"
                    : "text-content-tertiary hover:text-content",
                )}
                aria-label={t("payroll.viewTable")}
                aria-pressed={viewMode === "table"}
              >
                <ListIcon size={14} aria-hidden />
              </button>
              <button
                type="button"
                onClick={() => setViewMode("grid")}
                className={cn(
                  "flex h-9 w-9 items-center justify-center rounded-xl transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/60",
                  viewMode === "grid"
                    ? "border border-line bg-raised text-content shadow-soft"
                    : "text-content-tertiary hover:text-content",
                )}
                aria-label={t("payroll.viewGrid")}
                aria-pressed={viewMode === "grid"}
              >
                <LayoutGrid size={14} aria-hidden />
              </button>
            </div>
          </div>
        </div>

        {filtersActive ? (
          <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold text-content-secondary">
            <span className="tabular-nums">{t("payroll.resultsCount", { count: totalCount })}</span>
            <button
              type="button"
              onClick={resetFilters}
              className="rounded-full border border-line bg-raised px-2.5 py-1 font-black text-content-accent transition-colors hover:border-line-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/60"
            >
              {t("payroll.clearFilters")}
            </button>
          </div>
        ) : null}

        {canEditPayroll && selectableRows.length > 0 ? (
          <div className="flex flex-col justify-between gap-2 rounded-2xl border border-warning-line bg-warning-bg px-3 py-2 sm:flex-row sm:items-center print:hidden">
            <button
              type="button"
              onClick={toggleSelectAll}
              className="flex items-center gap-2 text-start text-sm font-black text-warning-content rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/60"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-warning-line bg-raised">
                {allSelected ? <CheckSquare size={16} className="text-content-accent" /> : <Square size={16} className="text-content-tertiary" />}
              </span>
              {t("payroll.selectAllPayable", { count: selectableRows.length, selected: selectedIds.size })}
            </button>

            <div className="flex flex-wrap items-center gap-2">
              {selectedIds.size > 0 ? (
                <span className="rounded-full border border-warning-line bg-raised px-2.5 py-1 text-[10px] font-black tabular-nums text-warning-content" dir="ltr">
                  {money.format(selectedTotal)}
                </span>
              ) : null}
              <Select value={payData.payment_method} onValueChange={(value) => setPayData({ ...payData, payment_method: value })}>
                <SelectTrigger
                  aria-label={t("payroll.payMethodLabel")}
                  className="h-9 w-32 rounded-xl border-warning-line bg-raised text-xs font-black text-content"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PAYMENT_METHODS.map((method) => (
                    <SelectItem key={method} value={method}>
                      {t(`payroll.method_${method}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                type="button"
                onClick={onRequestBulkPay}
                disabled={selectedIds.size === 0 || bulkPaying}
                className="h-9 rounded-xl bg-success px-4 text-xs font-black text-white hover:bg-success/85 focus-visible:ring-2 focus-visible:ring-accent-500/60 dark:text-zinc-950"
              >
                {bulkPaying ? t("payroll.bulkPayingLabel") : t("payroll.bulkPayLabel", { count: selectedIds.size })}
              </Button>
            </div>
          </div>
        ) : rows.length > 0 ? (
          <div className="flex items-center gap-2 rounded-2xl border border-line bg-raised px-3 py-2 text-[10px] font-bold text-content-tertiary">
            <Lock size={12} aria-hidden />
            {t("payroll.noPayableOnPage")}
          </div>
        ) : null}
      </div>

      {viewMode === "table" ? (
        // The wrapper is the scroll container on both axes: `sticky` on the
        // header is measured against the nearest scrolling ancestor, and an
        // `overflow-x-auto` wrapper that never scrolls vertically made the
        // header stick to nothing.
        <div className="max-h-[70vh] overflow-auto custom-scrollbar">
          <table className="w-full min-w-[1120px] text-start">
            <thead className="sticky top-0 z-10">
              <tr className="border-b border-line bg-sunken">
                <th scope="col" className="w-10 px-3 py-3 text-center">
                  <button
                    type="button"
                    onClick={toggleSelectAll}
                    className="mx-auto flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-raised transition-colors hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/60"
                    aria-label={t("payroll.selectAllPayable", { count: selectableRows.length, selected: selectedIds.size })}
                    disabled={!canEditPayroll || selectableRows.length === 0}
                  >
                    {allSelected ? <CheckSquare size={14} aria-hidden /> : <Square size={14} aria-hidden />}
                  </button>
                </th>
                <SortableHeader
                  label={t("payroll.tblEmployee")}
                  active={sortKey === "name"}
                  direction={sortDir}
                  onClick={() => changeSort("name", "asc")}
                />
                <SortableHeader
                  label={t("payroll.baseLabel")}
                  active={sortKey === "base"}
                  direction={sortDir}
                  onClick={() => changeSort("base")}
                  align="end"
                />
                <th scope="col" className="payroll-cell text-end text-[10px] font-black uppercase tracking-[0.14em] text-content-tertiary">
                  {t("payroll.commissionHeader")}
                </th>
                <th scope="col" className="payroll-cell text-end text-[10px] font-black uppercase tracking-[0.14em] text-content-tertiary">
                  {t("payroll.extrasHeader")}
                </th>
                <th scope="col" className="payroll-cell text-end text-[10px] font-black uppercase tracking-[0.14em] text-content-tertiary">
                  {t("payroll.deductionsHeader")}
                </th>
                <SortableHeader
                  label={t("payroll.netLabel")}
                  active={sortKey === "net"}
                  direction={sortDir}
                  onClick={() => changeSort("net", "desc")}
                  align="end"
                />
                <SortableHeader
                  label={t("payroll.statusHeader")}
                  active={sortKey === "status"}
                  direction={sortDir}
                  onClick={() => changeSort("status", "asc")}
                  align="center"
                />
                <SortableHeader
                  label={t("payroll.paymentHeader")}
                  active={sortKey === "payment_date"}
                  direction={sortDir}
                  onClick={() => changeSort("payment_date", "desc")}
                  align="center"
                />
                <th scope="col" className="payroll-cell text-center text-[10px] font-black uppercase tracking-[0.14em] text-content-tertiary print:hidden">
                  {t("payroll.actionHeader")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-subtle">
              {loading && rows.length === 0 ? (
                Array.from({ length: 5 }).map((_, index) => (
                  <tr key={`skeleton-${index}`} aria-hidden>
                    <td colSpan={10} className="px-4 py-3">
                      <div className="h-9 motion-safe:animate-pulse rounded-xl bg-sunken" />
                    </td>
                  </tr>
                ))
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-6 py-4">
                    <TableEmptyState
                      filtersActive={filtersActive}
                      period={periodText}
                      onRecalculate={onRecalculate}
                      onClearFilters={resetFilters}
                      canEditPayroll={canEditPayroll}
                    />
                  </td>
                </tr>
              ) : (
<<<<<<< Updated upstream
                rows.map((row) => {
                  const isSelected = selectedIds.has(String(row.id));
                  const canPay = row.status !== "paid" && row.status !== "cancelled";
                  const canEdit = row.status !== "paid" && row.status !== "cancelled";
                  const employee = employeeById.get(String(row.employee_id));
                  const deductions = toNumber(row.deduction_amount) + toNumber(row.advance_amount);

                  return (
                    <tr
                      key={String(row.id)}
                      className={cn(
                        "group transition-colors hover:bg-sunken/50",
                        isSelected && "bg-warning-bg/60",
                      )}
                    >
                      <td className="payroll-cell-tight text-center">
                        <button
                          type="button"
                          disabled={!canPay}
                          onClick={() => toggleSelect(row.id as string | number)}
                          className={cn(
                            "mx-auto flex h-9 w-9 items-center justify-center rounded-lg border transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/60",
                            !canPay && "cursor-not-allowed opacity-30",
                            isSelected ? "border-transparent bg-accent text-white shadow-soft" : "border-line bg-raised hover:border-line-strong",
                          )}
                          aria-label={t("payroll.selectRow", { name: String(row.employee_name_snapshot || "") })}
                          aria-pressed={isSelected}
                        >
                          {isSelected ? <CheckSquare size={14} aria-hidden /> : <Square size={14} aria-hidden />}
                        </button>
                      </td>
                      <td className="payroll-cell">
                        <EmployeeAvatar
                          imageUrl={employee?.profile_image_url || employee?.profileImageUrl}
                          name={String(row.employee_name_snapshot || "")}
                          role={String(row.role_snapshot || "")}
                          size="md"
                          showInfo
                        />
                      </td>
                      <td className="payroll-cell text-end text-sm font-bold tabular-nums text-content" dir="ltr">
                        {money.format(row.base_salary)}
                      </td>
                      <td className="payroll-cell text-end text-sm font-black tabular-nums text-info-content" dir="ltr">
                        {money.format(row.commission_amount)}
                      </td>
                      <td className="payroll-cell text-end text-sm font-black tabular-nums text-success-content" dir="ltr">
                        +{money.format(row.bonus_amount)}
                      </td>
                      <td className="payroll-cell text-end">
                        <div className="text-sm font-black tabular-nums text-danger-content" dir="ltr">
                          -{money.format(deductions)}
                        </div>
                        <div className="text-[9px] font-bold tabular-nums text-content-tertiary" dir="ltr">
                          {t("payroll.deductionShort")} {money.format(row.deduction_amount)} ·{" "}
                          {t("payroll.advanceShort")} {money.format(row.advance_amount)}
                        </div>
                      </td>
                      <td className="payroll-cell text-end">
                        <span className="payroll-money inline-block rounded-full bg-content px-3 py-1 text-sm font-black tabular-nums text-canvas" dir="ltr">
                          {money.format(row.net_salary)}
                        </span>
                      </td>
                      <td className="payroll-cell text-center">
                        <PayrollStatusBadge status={String(row.status || "")} />
                      </td>
                      <td className="payroll-cell text-center">
                        <PaymentCell row={row} />
                      </td>
                      <td className="payroll-cell print:hidden">
                        <div className="flex items-center justify-center gap-1">
                          {canPay ? (
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => openPayModal(row)}
                              className="h-9 rounded-xl bg-success px-3 text-[11px] font-black text-white hover:bg-success/85 focus-visible:ring-2 focus-visible:ring-accent-500/60 dark:text-zinc-950"
                            >
                              {t("payroll.payButton")}
                            </Button>
                          ) : (
                            <span
                              className="inline-flex items-center gap-1 rounded-full border border-line bg-sunken px-2 py-1 text-[9px] font-black text-content-tertiary"
                              title={row.status === "paid" ? t("payroll.paidLockedNote") : t("payroll.cancelledLockedNote")}
                            >
                              <Lock size={10} aria-hidden />
                              {t("payroll.lockedShort")}
                            </span>
                          )}
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                type="button"
                                variant="outline"
                                size="icon"
                                className="h-9 w-9 rounded-xl"
                                aria-label={t("payroll.rowActions", { name: String(row.employee_name_snapshot || "") })}
                              >
                                <MoreVertical size={14} aria-hidden />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-52 rounded-2xl">
                              <DropdownMenuItem
                                onClick={() =>
                                  exportService.downloadPdf(
                                    `/exports/payroll/${row.id}/pdf`,
                                    `payslip_${row.employee_name_snapshot}`,
                                  )
                                }
                                className="text-xs font-bold"
                              >
                                <FileSpreadsheet size={12} className="me-2" aria-hidden /> {t("payroll.payslipPdf")}
                              </DropdownMenuItem>
                              {row.status === "paid" && onSendWhatsApp ? (
                                <DropdownMenuItem
                                  onClick={() => onSendWhatsApp(row.id as string | number)}
                                  className="text-xs font-bold"
                                >
                                  <MessageCircle size={12} className="me-2" aria-hidden /> {t("payroll.sendWhatsapp")}
                                </DropdownMenuItem>
                              ) : null}
                              <DropdownMenuItem
                                onClick={() => fetchExpectedNet(row.employee_id as string | number)}
                                className="text-xs font-bold"
                              >
                                <ShieldCheck size={12} className="me-2" aria-hidden /> {t("payroll.disciplineReport")}
                              </DropdownMenuItem>
                              {canEdit ? (
                                <DropdownMenuItem onClick={() => openEditModal(row)} className="text-xs font-bold">
                                  <Pencil size={12} className="me-2" aria-hidden /> {t("payroll.manualEdit")}
                                </DropdownMenuItem>
                              ) : null}
                              {row.status !== "paid" && row.status !== "cancelled" ? (
                                <DropdownMenuItem
                                  onClick={() => handleAudit(row.id as string | number)}
                                  disabled={auditingId === row.id || row.status === "audited"}
                                  className="text-xs font-bold"
                                >
                                  <ShieldCheck size={12} className="me-2" aria-hidden />
                                  {auditingId === row.id ? t("payroll.auditingShort") : t("payroll.auditAction")}
                                </DropdownMenuItem>
                              ) : null}
                              {row.status !== "paid" && row.status !== "cancelled" ? (
                                <DropdownMenuItem
                                  onClick={() => setCancelId(row.id as number | string)}
                                  className="text-xs font-bold text-danger-content focus:text-danger-content data-[highlighted]:text-danger-content"
                                >
                                  <Trash2 size={12} className="me-2" aria-hidden /> {t("payroll.cancelRecord")}
                                </DropdownMenuItem>
                              ) : null}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </td>
                    </tr>
                  );
                })
=======
                rows.map((row) => (
                  <PayrollRow
                    key={String(row.id)}
                    row={row}
                    isSelected={selectedIds.has(String(row.id))}
                    employee={employeeById.get(String(row.employee_id))}
                    currency={money.currency}
                    rates={money.rates}
                    auditing={auditingId === row.id}
                    onToggleSelect={toggleSelect}
                    onPay={openPayModal}
                    onEdit={openEditModal}
                    onCancel={setCancelId}
                    onAudit={handleAudit}
                    onExpectedNet={fetchExpectedNet}
                    onSendWhatsApp={onSendWhatsApp}
                    canEditPayroll={canEditPayroll}
                  />
                ))
>>>>>>> Stashed changes
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3">
          {loading && rows.length === 0
            ? Array.from({ length: 3 }).map((_, index) => (
                <div key={`grid-skeleton-${index}`} className="h-64 motion-safe:animate-pulse rounded-2xl bg-sunken" aria-hidden />
              ))
            : rows.map((row) => {
                const isSelected = selectedIds.has(String(row.id));
                const canPay = row.status !== "paid" && row.status !== "cancelled";
                const employee = employeeById.get(String(row.employee_id));
                return (
                  <PremiumCard
                    key={String(row.id)}
                    className={cn("relative space-y-3 p-4", isSelected && "ring-2 ring-warning-line")}
                    animate={false}
                  >
                    {canPay && canEditPayroll ? (
                      <button
                        type="button"
                        onClick={() => toggleSelect(row.id as string | number)}
                        className="absolute start-3 top-3 flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-raised transition-colors hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/60"
                        aria-label={t("payroll.selectRow", { name: String(row.employee_name_snapshot || "") })}
                        aria-pressed={isSelected}
                      >
                        {isSelected ? <CheckSquare size={14} className="text-content-accent" aria-hidden /> : <Square size={14} aria-hidden />}
                      </button>
                    ) : null}
                    <div className="flex items-center justify-between gap-2 ps-8">
                      <EmployeeAvatar
                        imageUrl={employee?.profile_image_url || employee?.profileImageUrl}
                        name={String(row.employee_name_snapshot || "")}
                        role={String(row.role_snapshot || "")}
                        size="md"
                        showInfo
                      />
                      <PayrollStatusBadge status={String(row.status || "")} />
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <Cell label={t("payroll.baseLabel")} value={money.format(row.base_salary)} />
                      <Cell label={t("payroll.commissionHeader")} value={money.format(row.commission_amount)} tone="info" />
                      <Cell label={t("payroll.extrasHeader")} value={`+${money.format(row.bonus_amount)}`} tone="success" />
                      <Cell
                        label={t("payroll.deductionsHeader")}
                        value={`-${money.format(toNumber(row.deduction_amount) + toNumber(row.advance_amount))}`}
                        tone="danger"
                      />
                    </div>
                    <div className="flex items-center justify-between rounded-2xl bg-content p-3 text-canvas">
                      <span className="text-[10px] font-black text-canvas/60">{t("payroll.netLabel")}</span>
                      <span className="font-black tabular-nums" dir="ltr">
                        {money.format(row.net_salary)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[10px] font-bold text-content-tertiary">
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <CalendarDays size={11} aria-hidden />
                        <PaymentText row={row} />
                      </span>
                    </div>
                    {canEditPayroll ? (
                      <div className="flex gap-2">
                        {canPay ? (
                          <Button
                            type="button"
                            onClick={() => openPayModal(row)}
                            className="h-9 flex-1 rounded-xl bg-success text-xs font-black text-white hover:bg-success/85 focus-visible:ring-2 focus-visible:ring-accent-500/60 dark:text-zinc-950"
                          >
                            {t("payroll.payButton")}
                          </Button>
                        ) : null}
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => openEditModal(row)}
                          disabled={!canPay}
                          className="h-9 flex-1 rounded-xl text-xs font-black"
                        >
                          {t("payroll.editButton")}
                        </Button>
                      </div>
                    ) : null}
                  </PremiumCard>
                );
              })}
          {!loading && rows.length === 0 ? (
            <div className="col-span-full">
              <TableEmptyState
                filtersActive={filtersActive}
                period={periodText}
                onRecalculate={onRecalculate}
                onClearFilters={resetFilters}
                canEditPayroll={canEditPayroll}
              />
            </div>
          ) : null}
        </div>
      )}
    </PremiumCard>
  );
}

function TableEmptyState({
  filtersActive,
  period,
  onRecalculate,
  onClearFilters,
  canEditPayroll = true,
}: {
  filtersActive: boolean;
  period: string;
  onRecalculate: () => void;
  onClearFilters: () => void;
  canEditPayroll?: boolean;
}) {
  const { t } = useTranslation("owner");
  return (
    <EmptyState
      variant="table"
      icon={AlertCircle}
      title={t("payroll.noRecords")}
      message={t("payroll.noRecordsHint", { period })}
      action={
        !filtersActive && canEditPayroll ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onRecalculate}
            className="rounded-xl font-black"
          >
            <RefreshCw size={13} className="me-1.5" aria-hidden />
            {t("payroll.recalculate")}
          </Button>
        ) : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClearFilters}
            className="rounded-xl font-black"
          >
            {t("payroll.clearFilters")}
          </Button>
        )
      }
    />
  );
}

function SortableHeader({
  label,
  active,
  direction,
  onClick,
  align = "start",
}: {
  label: string;
  active: boolean;
  direction: "asc" | "desc";
  onClick: () => void;
  align?: "start" | "center" | "end";
}) {
  return (
    <th
      scope="col"
      aria-sort={active ? (direction === "asc" ? "ascending" : "descending") : "none"}
      className={cn(
        "payroll-cell text-[10px] font-black uppercase tracking-[0.14em] text-content-tertiary",
        align === "end" && "text-end",
        align === "center" && "text-center",
        align === "start" && "text-start",
      )}
    >
      <button
        type="button"
        onClick={onClick}
        className={cn(
          "inline-flex items-center gap-1 transition-colors hover:text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/60 rounded",
          active && "text-content",
          align === "end" && "flex-row-reverse",
        )}
      >
        {label}
        {active ? direction === "asc" ? <ChevronUp size={12} aria-hidden /> : <ChevronDown size={12} aria-hidden /> : null}
      </button>
    </th>
  );
}

function PaymentCell({ row }: { row: PayrollRecord }) {
  const { t } = useTranslation("owner");
  if (row.status !== "paid") {
    return <span className="text-xs font-bold text-content-tertiary">—</span>;
  }
  return (
    <div className="inline-flex flex-col items-center gap-0.5">
      <span className="inline-flex items-center gap-1 rounded-full border border-success-line bg-success-bg px-2 py-0.5 text-[9px] font-black text-success-content">
        <Wallet size={10} aria-hidden />
        {row.payment_method ? t(`payroll.method_${row.payment_method}`, row.payment_method) : "—"}
      </span>
      <span className="text-[9px] font-bold tabular-nums text-content-tertiary">{formatDate(row.payment_date)}</span>
    </div>
  );
}

function PaymentText({ row }: { row: PayrollRecord }) {
  const { t } = useTranslation("owner");
  if (row.status !== "paid") return <>{t("payroll.notPaidYet")}</>;
  return (
    <>
      {row.payment_method ? t(`payroll.method_${row.payment_method}`, row.payment_method) : "—"} ·{" "}
      {formatDate(row.payment_date)}
    </>
  );
}

function Cell({ label, value, tone }: { label: string; value: string; tone?: "info" | "success" | "danger" }) {
  return (
    <div className="rounded-xl border border-line bg-sunken p-2">
      <div className="text-[9px] font-black text-content-tertiary">{label}</div>
      <div
        className={cn(
          "font-black tabular-nums text-content",
          tone === "info" && "text-info-content",
          tone === "success" && "text-success-content",
          tone === "danger" && "text-danger-content",
        )}
        dir="ltr"
      >
        {value}
      </div>
    </div>
  );
}

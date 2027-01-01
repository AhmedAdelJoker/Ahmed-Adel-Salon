/** Catalog ServicesPanel — translated, RTL-safe, no invented trend metrics. */
import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle, Clock, Copy, Download, History, Layers, Pencil, Percent, Scissors, Sparkles, Trash2, XCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { TableCard } from "@/components/shared/TableCard";
import { StatCard } from "@/components/shared/PremiumUI";
import { Pagination, createPaginationState } from "@/components/shared/Pagination";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatCurrency, cn } from "@/lib/core/utils";
import { isItemActive } from "@/features/catalog/constants";
import type { ServiceRecord } from "@/types/catalog";
import type { CatalogSummary, PricingApi } from "@/features/catalog/utils/pricing";
import { TABLE_PAGE_SIZE, usePagedRows } from "@/lib/ui/tablePagination";
import ServiceAuditDrawer from "@/features/catalog/components/ServiceAuditDrawer";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export default function ServicesPanel({
  summary,
  rows,
  onEdit,
  onDelete,
  onDuplicate,
  onBulkToggle,
  isBulkLoading,
  pricing,
}: {
  summary: CatalogSummary;
  rows: ServiceRecord[];
  onEdit: (service: ServiceRecord) => void;
  onDelete: (id: number | string, version?: number | null) => void;
  onDuplicate: (service: ServiceRecord) => void;
  onBulkToggle: (services: ServiceRecord[], isActive: boolean) => void;
  isBulkLoading?: boolean;
  pricing: PricingApi;
}) {
  const { t, i18n } = useTranslation("owner");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [sortKey, setSortKey] = useState("name");
  const [sortDir, setSortDir] = useState("asc");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [auditService, setAuditService] = useState<ServiceRecord | null>(null);

  const categories = useMemo(
    () => [...new Set(rows.map((row) => row.category).filter(Boolean))] as string[],
    [rows],
  );

  const visibleRows = useMemo(() => {
    const filtered = rows.filter((row) => {
      const categoryOk = categoryFilter === "all" || row.category === categoryFilter;
      const statusOk =
        statusFilter === "all" ||
        (statusFilter === "active" ? isItemActive(row) : !isItemActive(row));
      return categoryOk && statusOk;
    });
    const factor = sortDir === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (sortKey === "name") {
        return factor * String(a.name_ar || a.name || "").localeCompare(
          String(b.name_ar || b.name || ""),
          i18n.language,
        );
      }
      const value = (service: ServiceRecord) => {
        if (sortKey === "price") return Number(service.price || 0);
        if (sortKey === "margin") return pricing.getServiceMargin(service);
        return Number(service.duration_minutes || 30);
      };
      return factor * (value(a) - value(b));
    });
  }, [rows, categoryFilter, statusFilter, sortKey, sortDir, pricing, i18n.language]);

  const { pageRows, page, setPage, total } = usePagedRows(visibleRows, TABLE_PAGE_SIZE);
  const activeLabel = t("catalog.table.active");
  const inactiveLabel = t("catalog.table.inactive");
  const selectedServices = rows.filter((row) => selected.has(String(row.id)));

  const toggleSelected = (id: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const exportCsv = () => {
    const head = [t("catalog.table.service"), t("catalog.table.category"), t("catalog.table.price"), t("catalog.table.cost"), t("catalog.table.profit"), t("catalog.table.duration"), t("catalog.table.status")];
    const lines = visibleRows.map((row) => [
      String(row.name_ar || row.name || ""),
      String(row.category || ""),
      String(row.price || 0),
      String(pricing.getServiceOperationalCost(row)),
      String(pricing.getServiceProfit(row)),
      String(row.duration_minutes || 30),
      isItemActive(row) ? activeLabel : inactiveLabel,
    ]);
    const csv = [head, ...lines]
      .map((line) => line.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(","))
      .join("\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `services-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Filter / sort / bulk bar — one full-width row above the ledger. */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-line/60 bg-raised p-3">
        <Select value={categoryFilter} onValueChange={setCategoryFilter}>
          <SelectTrigger className="h-10 w-[170px] rounded-xl border-line/60 bg-sunken text-xs font-bold" aria-label={t("catalog.filters.category")}>
            <SelectValue placeholder={t("catalog.filters.category")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("catalog.filters.category")}</SelectItem>
            {categories.map((category) => (
              <SelectItem key={category} value={category}>{category}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="h-10 w-[160px] rounded-xl border-line/60 bg-sunken text-xs font-bold" aria-label={t("catalog.filters.status")}>
            <SelectValue placeholder={t("catalog.filters.status")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("catalog.filters.status")}</SelectItem>
            <SelectItem value="active">{activeLabel}</SelectItem>
            <SelectItem value="inactive">{inactiveLabel}</SelectItem>
          </SelectContent>
        </Select>

        <Select value={sortKey} onValueChange={setSortKey}>
          <SelectTrigger className="h-10 w-[150px] rounded-xl border-line/60 bg-sunken text-xs font-bold" aria-label={t("catalog.filters.sort")}>
            <SelectValue placeholder={t("catalog.filters.sort")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="name">{t("catalog.filters.sortName")}</SelectItem>
            <SelectItem value="price">{t("catalog.filters.sortPrice")}</SelectItem>
            <SelectItem value="margin">{t("catalog.filters.sortMargin")}</SelectItem>
            <SelectItem value="duration">{t("catalog.filters.sortDuration")}</SelectItem>
          </SelectContent>
        </Select>

        <Select value={sortDir} onValueChange={setSortDir}>
          <SelectTrigger className="h-10 w-[130px] rounded-xl border-line/60 bg-sunken text-xs font-bold" aria-label={t("catalog.filters.sort")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="asc">{t("catalog.filters.asc")}</SelectItem>
            <SelectItem value="desc">{t("catalog.filters.desc")}</SelectItem>
          </SelectContent>
        </Select>

        <Button variant="ghost" size="sm" onClick={exportCsv} className="h-10 rounded-xl px-3 text-xs font-black" aria-label={t("catalog.export")}>
          <Download size={15} className="ms-1" aria-hidden="true" />
          {t("catalog.export")}
        </Button>

        {(categoryFilter !== "all" || statusFilter !== "all") && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => { setCategoryFilter("all"); setStatusFilter("all"); }}
            className="h-10 rounded-xl px-3 text-xs font-bold text-content-secondary"
          >
            {t("catalog.filters.clear")}
          </Button>
        )}
      </div>

      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-accent/30 bg-accent/5 p-3">
          <span className="text-xs font-black text-content">{t("catalog.bulk.selected", { count: selected.size })}</span>
          <Button size="sm" disabled={isBulkLoading} onClick={() => onBulkToggle(selectedServices, true)} className="h-9 rounded-xl px-4 text-xs font-black">
            {t("catalog.bulk.activate")}
          </Button>
          <Button size="sm" variant="outline" disabled={isBulkLoading} onClick={() => onBulkToggle(selectedServices, false)} className="h-9 rounded-xl px-4 text-xs font-black">
            {t("catalog.bulk.deactivate")}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())} className="h-9 rounded-xl px-3 text-xs font-bold text-content-secondary">
            {t("catalog.bulk.clear")}
          </Button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label={t("catalog.stats.total")}
          value={summary.total}
          icon={Scissors}
          variant="info"
          delay={0.1}
        />
        <StatCard
          label={t("catalog.stats.active")}
          value={summary.active}
          icon={Sparkles}
          variant="success"
          delay={0.2}
        />
        <StatCard
          label={t("catalog.stats.categories")}
          value={summary.categories}
          icon={Layers}
          variant="primary"
          delay={0.3}
        />
        <StatCard
          label={t("catalog.stats.avgMargin")}
          value={`${summary.averageMargin.toFixed(1)}%`}
          icon={Percent}
          variant="warning"
          delay={0.4}
        />
      </div>

      <TableCard
        title={t("catalog.table.title")}
        description={t("catalog.table.description")}
        count={rows.length}
      >
        {visibleRows.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-sunken">
              <Scissors size={28} className="text-content-secondary" aria-hidden="true" />
            </div>
            <h4 className="text-sm font-black text-content">{t("catalog.empty.title")}</h4>
            <p className="mt-1 text-xs font-bold text-content-secondary">
              {t("catalog.empty.message")}
            </p>
          </div>
        ) : (
          <>
            {/* Desktop table */}
            <div className="custom-scrollbar hidden overflow-x-auto lg:block">
              <Table>
                <TableHeader className="bg-sunken/30">
                  <TableRow className="h-12 border-line/40 hover:bg-transparent">
                    <TableHead className="w-10 px-3">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-accent"
                        aria-label={t("catalog.bulk.selected", { count: pageRows.length })}
                        checked={pageRows.length > 0 && pageRows.every((row) => selected.has(String(row.id)))}
                        onChange={(event) =>
                          setSelected((current) => {
                            const next = new Set(current);
                            pageRows.forEach((row) => event.target.checked ? next.add(String(row.id)) : next.delete(String(row.id)));
                            return next;
                          })
                        }
                      />
                    </TableHead>
                    <TableHead className="whitespace-nowrap px-5 text-start text-[10px] font-black tracking-wide text-content-secondary">
                      {t("catalog.table.service")}
                    </TableHead>
                    <TableHead className="whitespace-nowrap text-start text-[10px] font-black tracking-wide text-content-secondary">
                      {t("catalog.table.category")}
                    </TableHead>
                    <TableHead className="whitespace-nowrap text-start text-[10px] font-black tracking-wide text-content-secondary">
                      {t("catalog.table.price")}
                    </TableHead>
                    <TableHead className="whitespace-nowrap text-start text-[10px] font-black tracking-wide text-content-secondary">
                      {t("catalog.table.costProfit")}
                    </TableHead>
                    <TableHead className="whitespace-nowrap text-start text-[10px] font-black tracking-wide text-content-secondary">
                      {t("catalog.table.duration")}
                    </TableHead>
                    <TableHead className="whitespace-nowrap text-center text-[10px] font-black tracking-wide text-content-secondary">
                      {t("catalog.table.status")}
                    </TableHead>
                    <TableHead className="whitespace-nowrap px-5 text-end text-[10px] font-black tracking-wide text-content-secondary">
                      {t("catalog.table.actions")}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pageRows.map((service) => (
                    <TableRow
                      key={service.id}
                      className="group border-line/40 transition-colors hover:bg-sunken/30"
                    >
                      <TableCell className="w-10 px-3 py-4">
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-accent"
                          aria-label={`${t("catalog.bulk.selected", { count: 1 })}: ${service.name_ar || service.name}`}
                          checked={selected.has(String(service.id))}
                          onChange={() => toggleSelected(String(service.id))}
                        />
                      </TableCell>
                      <TableCell className="max-w-[260px] px-5 py-4">
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-sunken text-accent/50">
                            <Scissors size={16} aria-hidden="true" />
                          </div>
                          <div className="min-w-0">
                            <div
                              className="truncate text-sm font-black leading-none text-content"
                              title={(service.name_ar || service.name || "") as string}
                            >
                              {service.name_ar || service.name}
                            </div>
                            {(service.ingredients || []).length > 0 && (
                              <span className="text-[10px] font-bold text-accent/60">
                                {(service.ingredients || []).length} {t("catalog.table.ingredients")}
                              </span>
                            )}
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="max-w-[140px]">
                        <span
                          className="inline-flex max-w-full truncate rounded-lg border border-line bg-sunken px-2.5 py-1 text-[11px] font-bold text-content-secondary"
                          title={(service.category || "") as string}
                        >
                          {service.category || "—"}
                        </span>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <span className="text-sm font-black tabular-nums text-content">
                          {formatCurrency(service.price)}
                        </span>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <div className="flex flex-col gap-1 text-xs tabular-nums">
                          <span className="font-bold text-content-secondary">
                            {t("catalog.table.cost")} {formatCurrency(pricing.getServiceOperationalCost(service))}
                          </span>
                          <span
                            className={cn(
                              "inline-flex w-fit rounded-full border px-2 py-0.5 text-[11px] font-black",
                              pricing.getServiceProfit(service) >= 0
                                ? "border-success-line bg-success text-white"
                                : "border-danger-line bg-danger text-white",
                            )}
                          >
                            {t("catalog.table.profit")} {formatCurrency(pricing.getServiceProfit(service))}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-sunken px-2.5 py-1 text-xs font-black tabular-nums text-content">
                          <Clock size={12} className="text-content-secondary" aria-hidden="true" />
                          {service.duration_minutes || 30} {t("catalog.table.duration").toLowerCase()}
                        </span>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-center">
                        <div className="flex flex-col items-center gap-1">
                          {isItemActive(service) ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-success-line bg-success px-2.5 py-1 text-[10px] font-black text-white">
                              <CheckCircle size={11} strokeWidth={3} aria-hidden="true" />
                              {activeLabel}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full border border-line bg-sunken px-2.5 py-1 text-[10px] font-black text-content-secondary">
                              <XCircle size={11} strokeWidth={3} aria-hidden="true" />
                              {inactiveLabel}
                            </span>
                          )}
                          {pricing.getServiceLowStockCount(service) > 0 && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-warning-line bg-warning px-2 py-0.5 text-[9px] font-black text-white">
                              <AlertTriangle size={10} aria-hidden="true" />
                              {t("catalog.table.lowStock")}
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap px-5">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => setAuditService(service)}
                            className="h-9 w-9 rounded-xl border border-line bg-raised text-content-secondary hover:text-accent"
                            aria-label={t("catalog.audit.open")}
                            title={t("catalog.audit.open")}
                          >
                            <History size={14} aria-hidden="true" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => onDuplicate(service)}
                            className="h-9 w-9 rounded-xl border border-line bg-raised text-content-secondary hover:text-accent"
                            aria-label={t("catalog.duplicate")}
                            title={t("catalog.duplicate")}
                          >
                            <Copy size={14} aria-hidden="true" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => onEdit(service)}
                            className="h-9 w-9 rounded-xl border border-line bg-raised text-content-secondary hover:text-accent"
                            aria-label={t("catalog.table.edit")}
                            title={t("catalog.table.edit")}
                          >
                            <Pencil size={14} aria-hidden="true" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => onDelete(service.id as number | string, service.version ?? null)}
                            className="h-9 w-9 rounded-xl border border-line bg-raised text-content-secondary hover:bg-danger hover:text-white"
                            aria-label={t("catalog.table.delete")}
                            title={t("catalog.table.delete")}
                          >
                            <Trash2 size={14} aria-hidden="true" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            {/* Mobile cards */}
            <div className="grid gap-3 p-4 lg:hidden">
              {pageRows.map((service) => (
                <div key={service.id} className="space-y-3 rounded-2xl border border-line bg-raised p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <input
                        type="checkbox"
                        className="mt-3 h-4 w-4 shrink-0 accent-accent"
                        aria-label={`${t("catalog.bulk.selected", { count: 1 })}: ${service.name_ar || service.name}`}
                        checked={selected.has(String(service.id))}
                        onChange={() => toggleSelected(String(service.id))}
                      />
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-line bg-sunken text-accent/50">
                        <Scissors size={16} aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <div className="line-clamp-2 text-sm font-black leading-tight text-content">
                          {service.name_ar || service.name}
                        </div>
                        <div className="truncate text-[11px] font-bold text-content-secondary">
                          {service.category || "—"}
                          {(service.ingredients || []).length > 0 &&
                            ` · ${(service.ingredients || []).length} ${t("catalog.table.ingredients")}`}
                        </div>
                      </div>
                    </div>
                    {isItemActive(service) ? (
                      <span className="shrink-0 rounded-full border border-success-line bg-success px-2 py-1 text-[10px] font-black text-white">
                        {activeLabel}
                      </span>
                    ) : (
                      <span className="shrink-0 rounded-full border border-line bg-sunken px-2 py-1 text-[10px] font-black text-content-secondary">
                        {inactiveLabel}
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-xl border border-line bg-sunken p-2.5">
                      <div className="text-[9px] font-black tracking-wide text-content-secondary">{t("catalog.table.price")}</div>
                      <div className="mt-1 text-sm font-black tabular-nums text-content">{formatCurrency(service.price)}</div>
                    </div>
                    <div className="rounded-xl border border-line bg-sunken p-2.5">
                      <div className="text-[9px] font-black tracking-wide text-content-secondary">{t("catalog.table.cost")}</div>
                      <div className="mt-1 text-sm font-black tabular-nums text-content">
                        {formatCurrency(pricing.getServiceOperationalCost(service))}
                      </div>
                    </div>
                    <div className={cn("rounded-xl border p-2.5", pricing.getServiceProfit(service) >= 0 ? "border-success-line bg-success" : "border-danger-line bg-danger")}>
                      <div className="text-[9px] font-black tracking-wide text-white">{t("catalog.table.profit")}</div>
                      <div className="mt-1 text-sm font-black tabular-nums text-white">
                        {formatCurrency(pricing.getServiceProfit(service))}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-sunken px-3 py-1.5 text-xs font-black tabular-nums text-content">
                      <Clock size={12} aria-hidden="true" />
                      {service.duration_minutes || 30} {t("catalog.table.duration").toLowerCase()}
                      {pricing.getServiceLowStockCount(service) > 0 && (
                        <span className="rounded-full border border-warning-line bg-warning px-1.5 py-0.5 text-[9px] text-white">
                          {t("catalog.table.lowStock")}
                        </span>
                      )}
                    </span>
                    <div className="flex items-center gap-2">
                      <Button variant="ghost" size="sm" onClick={() => setAuditService(service)} className="h-9 w-9 rounded-xl border border-line text-content-secondary" aria-label={t("catalog.audit.open")}>
                        <History size={14} aria-hidden="true" />
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => onDuplicate(service)} className="h-9 w-9 rounded-xl border border-line text-content-secondary" aria-label={t("catalog.duplicate")}>
                        <Copy size={14} aria-hidden="true" />
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => onEdit(service)} className="h-9 rounded-xl px-4 text-xs font-black">
                        <Pencil size={14} className="ms-1" aria-hidden="true" />
                        {t("catalog.table.edit")}
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => onDelete(service.id as number | string, service.version ?? null)} className="h-9 w-9 rounded-xl border border-line text-content-secondary hover:text-danger" aria-label={t("catalog.table.delete")}>
                        <Trash2 size={14} aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {total > TABLE_PAGE_SIZE && (
              <div className="border-t border-line px-2 py-1">
                <Pagination
                  paginator={createPaginationState({ page, size: TABLE_PAGE_SIZE, total })}
                  onPageChange={setPage}
                  showSizeChanger={false}
                  locale={i18n.language.startsWith("ar") ? "ar" : "en"}
                />
              </div>
            )}
          </>
        )}
      </TableCard>

      <ServiceAuditDrawer
        service={auditService}
        open={!!auditService}
        onOpenChange={(open) => !open && setAuditService(null)}
      />
    </div>
  );
}

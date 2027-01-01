import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import i18n from "@/i18n";
import {
  ArrowRight,
  Eye,
  Printer,
  Receipt,
  Search,
  ShieldCheck,
} from "lucide-react";
import { TableCard } from "@/components/shared/TableCard";
import { Pagination, createPaginationState } from "@/components/shared/Pagination";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { formatCurrency } from "@/lib/core/utils";
import { TABLE_PAGE_SIZE, usePagedRows } from "@/lib/ui/tablePagination";
import type { TodayInvoice } from "@/features/cashier-dashboard/types";

function escapeRegExp(string: string): string {
  return string.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function highlightText(
  text: string | number | null | undefined,
  query: string,
): ReactNode {
  if (!query || !text) return text as ReactNode;
  const safeQuery = escapeRegExp(query);
  const regex = new RegExp(`(${safeQuery})`, "gi");
  const parts = String(text).split(regex);
  return parts.map((part, i) =>
    // Use a new regex instance per test to avoid lastIndex mutation issues with /g flag
    new RegExp(safeQuery, "i").test(part) ? (
      <mark
        key={i}
        className="bg-accent/20 text-accent font-bold rounded-sm px-0.5"
      >
        {part}
      </mark>
    ) : (
      part
    ),
  );
}

export interface TodayInvoicesListProps {
  invoices: TodayInvoice[];
  searchTerm: string;
  onSearchChange: (value: string) => void;
  onArchive: () => void;
  onView: (invoice: TodayInvoice) => void;
  onPrint: (invoice: TodayInvoice) => void;
  onRequestAdjustment: (invoice: TodayInvoice) => void;
}

export function TodayInvoicesList({
  invoices,
  searchTerm,
  onSearchChange,
  onArchive,
  onView,
  onPrint,
  onRequestAdjustment,
}: TodayInvoicesListProps) {
  const { t } = useTranslation("dashboards");
  const { pageRows, page, setPage, total } = usePagedRows(invoices, TABLE_PAGE_SIZE);
  return (
    <TableCard
      title={t("cashier.invoicesList.title")}
      description={t("cashier.invoicesList.description")}
      count={invoices.length}
      tools={
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search
              className="absolute right-3 top-1/2 -translate-y-1/2 text-content-secondary/60"
              size={14}
            />
            <Input
              value={searchTerm}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={t("cashier.invoicesList.searchPlaceholder")}
              aria-label={t("cashier.invoicesList.searchPlaceholder")}
              className="pe-9 h-9 text-xs font-bold"
            />
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={onArchive}
            className="h-9 text-xs font-bold"
          >
            {t("cashier.invoicesList.archive")} <ArrowRight size={14} className="me-2 rotate-180" />
          </Button>
        </div>
      }
      footer={
        total > TABLE_PAGE_SIZE ? (
          <div className="border-t border-line px-2 py-1">
            <Pagination
              paginator={createPaginationState({
                page,
                size: TABLE_PAGE_SIZE,
                total,
              })}
              onPageChange={setPage}
              showSizeChanger={false}
              locale={i18n.language.startsWith("ar") ? "ar" : "en"}
            />
          </div>
        ) : undefined
      }
    >
      <div className="overflow-x-auto max-h-[400px] overflow-y-auto">
        <Table>
          <TableHeader className="sticky top-0 bg-raised z-10">
            <TableRow>
              <TableHead className="h-10 text-xs font-bold">
                {t("cashier.invoicesList.invoiceNo")}
              </TableHead>
              <TableHead className="h-10 text-xs font-bold">
                {t("cashier.invoicesList.customer")}
              </TableHead>
              <TableHead className="h-10 text-xs font-bold">
                {t("cashier.invoicesList.value")}
              </TableHead>
              <TableHead className="h-10 text-xs font-bold text-center">
                {t("cashier.invoicesList.payment")}
              </TableHead>
              <TableHead className="h-10 text-xs font-bold text-center">
                {t("cashier.invoicesList.actions")}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {invoices.length > 0 ? (
              pageRows.map((inv) => (
                <TableRow
                  key={inv.id}
                  className="hover:bg-sunken/50 transition-colors group"
                >
                  <TableCell className="py-3 font-extrabold text-content tabular-nums text-xs">
                    #{highlightText(inv.invoice_no || inv.id, searchTerm)}
                  </TableCell>
                  <TableCell className="py-3 text-xs font-bold text-content-secondary">
                    {highlightText(
                      inv.customer_name || t("cashier.invoicesList.generalCustomer"),
                      searchTerm,
                    )}
                  </TableCell>
                  <TableCell className="py-3 text-xs font-extrabold text-accent tabular-nums">
                    {formatCurrency(inv.total_amount)}
                  </TableCell>
                  <TableCell className="py-3 text-center">
                    <Badge
                      variant="secondary"
                      className="text-xs h-6 px-2 font-bold"
                    >
                      {inv.payment_method === "cash"
                        ? t("cashier.invoicesList.cash")
                        : t("cashier.invoicesList.card")}
                    </Badge>
                  </TableCell>
                  <TableCell className="py-3">
                    <div className="flex justify-center gap-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-9 w-9 border border-line bg-sunken/60 hover:bg-raised hover:text-accent"
                        aria-label={t("cashier.invoicesList.view")}
                        title={t("cashier.invoicesList.view")}
                        onClick={() => onView(inv)}
                      >
                        <Eye size={14} />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-9 w-9 border border-line bg-sunken/60 hover:bg-raised hover:text-accent"
                        aria-label={t("cashier.invoicesList.print")}
                        title={t("cashier.invoicesList.print")}
                        onClick={() => onPrint(inv)}
                      >
                        <Printer size={14} />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-9 w-9 border border-line bg-sunken/60 hover:bg-raised hover:text-warning"
                        aria-label={t("cashier.invoicesList.adjustment")}
                        title={t("cashier.invoicesList.adjustment")}
                        onClick={() => onRequestAdjustment(inv)}
                      >
                        <ShieldCheck size={14} />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell
                  colSpan={5}
                  className="py-12 text-center opacity-50"
                >
                  <Receipt
                    size={32}
                    className="mx-auto text-content-secondary mb-2"
                  />
                  <p className="text-xs font-bold">
                    {t("cashier.invoicesList.empty")}
                  </p>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </TableCard>
  );
}

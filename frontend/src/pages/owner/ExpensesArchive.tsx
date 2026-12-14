import { Link, useNavigate } from "react-router-dom";
import {
  Archive,
  ArrowRight,
  CalendarDays,
  FileSpreadsheet,
  FileText,
  History,
  LockKeyhole,
  Printer,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { ArchiveMonthGrid, ExpenseDetailsPanel } from "@/features/expenses";
import { ArchiveFilters } from "@/features/expenses/components/archive/ArchiveFilters";
import { ArchiveKpiStrip } from "@/features/expenses/components/archive/ArchiveKpiStrip";
import { ArchiveLedger } from "@/features/expenses/components/archive/ArchiveLedger";
import { LockedMonthsStrip } from "@/features/expenses/components/archive/LockedMonthsStrip";
import { useExpensesArchive } from "@/features/expenses/hooks/useExpensesArchive";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { PageHeader } from "@/components/shared/PremiumUI";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { ExpenseRecord } from "@/types/expenses";

/**
 * Expenses archive — the settled-money ledger (approved rows only, read-only).
 * All state lives in `useExpensesArchive` (filters are URL-backed); this
 * component only composes the header, the months/details tabs and the detail
 * dialog.
 */
export default function ExpensesArchive() {
  const { t } = useTranslation("owner");
  const navigate = useNavigate();
  const archive = useExpensesArchive();

  return (
    <div className="erp-page-container space-y-6 pb-10">
      <PageHeader
        className="mb-0"
        title={t("expensesArch.title")}
        subtitle={t("expensesArch.subtitle")}
        badge={t("expensesArch.badge")}
        icon={Archive}
        actions={
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <Button
              variant="outline"
              onClick={() => void archive.handleExport("csv")}
              loading={archive.exporting === "csv"}
              disabled={archive.invalidDateRange || archive.exporting !== null}
              className="h-11 rounded-xl px-4 text-xs font-black"
            >
              <FileText size={16} className="me-1.5" aria-hidden="true" />{" "}
              {t("expensesArch.exportCsv")}
            </Button>
            <Button
              variant="outline"
              onClick={() => void archive.handleExport("excel")}
              loading={archive.exporting === "excel"}
              disabled={archive.invalidDateRange || archive.exporting !== null}
              className="h-11 rounded-xl px-4 text-xs font-black"
            >
              <FileSpreadsheet
                size={16}
                className="me-1.5"
                aria-hidden="true"
              />{" "}
              {t("expensesArch.exportExcel")}
            </Button>
            <Button
              variant="outline"
              onClick={() => window.print()}
              className="h-11 rounded-xl px-4 text-xs font-black"
            >
              <Printer size={16} className="me-1.5" aria-hidden="true" />{" "}
              {t("expensesArch.print")}
            </Button>
            <Button
              asChild
              variant="ghost"
              className="h-11 rounded-xl border border-line bg-raised px-4 text-xs font-black"
            >
              <Link to="/expenses">
                <ArrowRight size={16} className="me-1.5" aria-hidden="true" />{" "}
                {t("expensesArch.backToExpenses")}
              </Link>
            </Button>
          </div>
        }
      />

      <Tabs
        value={archive.viewMode}
        onValueChange={(value) => archive.updateArchiveLocation({ view: value })}
      >
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <TabsList
            aria-label={t("expensesArch.tabsLabel")}
            className="flex h-auto flex-1 flex-wrap justify-start gap-1.5 rounded-2xl border border-line bg-raised p-1.5 shadow-soft"
          >
            <TabsTrigger
              value="months"
              className="min-h-11 gap-2 rounded-xl px-4 text-xs font-black"
            >
              <CalendarDays size={15} aria-hidden="true" />{" "}
              {t("expensesArch.viewMonths")}
            </TabsTrigger>
            <TabsTrigger
              value="details"
              className="min-h-11 gap-2 rounded-xl px-4 text-xs font-black"
            >
              <History size={15} aria-hidden="true" />{" "}
              {t("expensesArch.viewLedger")}
            </TabsTrigger>
          </TabsList>
          <Badge
            variant="outline"
            className="hidden min-h-11 items-center gap-1.5 rounded-xl px-3 text-[11px] font-black text-content-tertiary sm:inline-flex"
          >
            <LockKeyhole size={12} aria-hidden="true" />{" "}
            {t("expensesArch.readOnly")}
          </Badge>
        </div>

        <TabsContent value="months" className="mt-5">
          <ArchiveMonthGrid
            year={archive.gridYear}
            createdBy={archive.filters.created_by}
            creator={archive.selectedCreator}
            onYearChange={(year) => archive.updateArchiveLocation({ year })}
            onSelectMonth={archive.selectMonth}
            onYearDetail={archive.selectYear}
          />
        </TabsContent>

        <TabsContent value="details" className="mt-5 space-y-5">
          <ArchiveKpiStrip
            loading={archive.loading}
            hasLoaded={archive.hasLoaded}
            totalAmount={archive.totalAmount}
            total={archive.total}
            average={archive.average}
            pageCount={archive.items.length}
          />

          <ArchiveFilters
            filters={archive.filters}
            qDraft={archive.qDraft}
            onQDraftChange={archive.setQDraft}
            onPatch={archive.patchFilters}
            onReset={archive.handleReset}
            creators={archive.creators}
            categoryValues={archive.categoryValues}
            invalidDateRange={archive.invalidDateRange}
            hasActiveFilters={archive.hasActiveFilters}
            periodLabel={archive.periodLabel}
            totalPages={archive.totalPages}
            total={archive.total}
            categoryLabel={archive.categoryLabel}
            methodLabel={archive.methodLabel}
          />

          <LockedMonthsStrip />

          <ArchiveLedger
            items={archive.items}
            total={archive.total}
            totalPages={archive.totalPages}
            loading={archive.loading}
            loadError={archive.loadError}
            page={archive.filters.page}
            sortBy={archive.filters.sortBy}
            sortDir={archive.filters.sortDir}
            creators={archive.creators}
            paginator={archive.paginator}
            hasActiveFilters={archive.hasActiveFilters}
            categoryBreakdown={archive.categoryBreakdown}
            onToggleSort={archive.toggleSort}
            onPageChange={(page) => archive.patchFilters({ page })}
            onSizeChange={(size) =>
              archive.patchFilters({ limit: size, page: 1 })
            }
            onRetry={() => void archive.fetchArchive(archive.filters)}
            onReset={archive.handleReset}
            onView={archive.openDetailFor}
            categoryLabel={archive.categoryLabel}
            methodLabel={archive.methodLabel}
            statusLabel={archive.statusLabel}
          />
        </TabsContent>
      </Tabs>

      <Dialog open={archive.openDetail} onOpenChange={archive.setOpenDetail}>
        <DialogContent className="max-w-lg overflow-hidden rounded-[2rem] border-line bg-raised p-0 shadow-elev4">
          <ExpenseDetailsPanel
            viewItem={archive.detailItem as ExpenseRecord | null}
            canEdit={false}
            onClose={() => archive.setOpenDetail(false)}
            onEdit={() => {}}
            onNavigate={(href) => navigate(href)}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}

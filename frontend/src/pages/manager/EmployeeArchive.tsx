import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Archive,
  CalendarClock,
  Check,
  Download,
  Eye,
  HelpCircle,
  RefreshCw,
  RotateCcw,
  Search,
  Users,
  X,
} from "lucide-react";
import { toast } from "react-hot-toast";
import {
  downloadEmployeeExport,
  restoreEmployee,
} from "@/features/hr/api/employees";
import {
  useEmployeeStats,
  useEmployeesArchive,
  useInvalidateEmployees,
} from "@/hooks/useApi";
import {
  archiveReasonLabel,
  formatEmployeeDate,
  jobTitleLabel,
  normalizeEmployeeRecord,
  tenureBetween,
} from "@/features/hr/utils/helpers";
import { ARCHIVE_REASON_VALUES } from "@/features/hr";
import { getIntlLocale } from "@/lib/format/locale";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { EmptyState } from "@/components/shared/EmptyState";
import { PageHeader } from "@/components/shared/PremiumUI";
import { Pagination, createPaginationState } from "@/components/shared/Pagination";
import { EmployeePhoto } from "@/components/shared/EmployeePhoto";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/core/utils";
import { useUI } from "@/context/UIContext";
import { exportService } from "@/services/exportService";

const PAGE_SIZE = 25;
const ANY_REASON = "any";

/**
 * The archive export's column picker, in the server's default column order.
 * The keys are the export endpoint's own (`/exports/employees/archive/*`);
 * sending none of them means "all, in this order".
 */
const ARCHIVE_EXPORT_COLUMNS = [
  { key: "id", labelKey: "empArch.exportCol.id" },
  { key: "full_name", labelKey: "empArch.exportCol.fullName" },
  { key: "username", labelKey: "empArch.exportCol.username" },
  { key: "role", labelKey: "empArch.exportCol.role" },
  { key: "phone_primary", labelKey: "empArch.exportCol.phonePrimary" },
  { key: "phone_secondary", labelKey: "empArch.exportCol.phoneSecondary" },
  { key: "city", labelKey: "empArch.exportCol.city" },
  { key: "governorate", labelKey: "empArch.exportCol.governorate" },
  { key: "hire_date", labelKey: "empArch.exportCol.hireDate" },
  { key: "base_salary", labelKey: "empArch.exportCol.baseSalary" },
  { key: "commission_rate", labelKey: "empArch.exportCol.commissionRate" },
  { key: "archived_at", labelKey: "empArch.exportCol.archivedAt" },
  { key: "archive_reason", labelKey: "empArch.exportCol.archiveReason" },
  { key: "archived_by", labelKey: "empArch.exportCol.archivedBy" },
] as const;

const ALL_EXPORT_COLUMNS: string[] = ARCHIVE_EXPORT_COLUMNS.map(
  (column) => column.key,
);

/** The shared checkbox look for row / select-all / card selection boxes. */
const selectionBoxClass = (selected: boolean) =>
  cn(
    "flex h-5 w-5 shrink-0 items-center justify-center rounded border-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
    selected ? "border-accent bg-accent" : "border-line hover:border-accent",
  );

/**
 * The archive, read the way it is actually used: who left, when, why, how long
 * they were here, and one control that brings them back.
 *
 * Three things this replaced. The page used to load up to a thousand rows and
 * search them in the browser, so a roster of leavers past that limit became
 * unsearchable and the owner had no way to know the list was cut short. It
 * printed a hire date and no departure date, because the API never sent the
 * departure date — there was no column to read it from. And "restore" was a
 * field write that set the employee active again while leaving the POS and
 * booking switches switched off by the archive, so a returned barber showed up
 * on the team list invisible at the till.
 */
export default function EmployeeArchive() {
  const { t, i18n } = useTranslation("owner");
  const locale = getIntlLocale(i18n.resolvedLanguage || i18n.language || "ar");
  const navigate = useNavigate();
  const invalidateEmployees = useInvalidateEmployees();
  const { openEmployeeQuickView } = useUI();

  const [searchTerm, setSearchTerm] = useState("");
  const [query, setQuery] = useState("");
  const [reasonFilter, setReasonFilter] = useState<string>(ANY_REASON);
  const [page, setPage] = useState(1);
  const [confirmTarget, setConfirmTarget] = useState<any | null>(null);
  const [isActionLoading, setIsActionLoading] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string | number>>(
    new Set(),
  );
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  useEffect(() => {
    const id = setTimeout(() => setQuery(searchTerm.trim()), 350);
    return () => clearTimeout(id);
  }, [searchTerm]);

  useEffect(() => {
    setPage(1);
  }, [query, reasonFilter]);

  // Selections belong to the rows they were made on: a new search, a new
  // reason filter or a new page must drop them, never act on hidden rows.
  useEffect(() => {
    setSelectedIds(new Set());
  }, [query, reasonFilter, page]);

  const params = useMemo(
    () => ({
      ...(query ? { q: query } : {}),
      ...(reasonFilter !== ANY_REASON ? { reason: reasonFilter } : {}),
      skip: (page - 1) * PAGE_SIZE,
      limit: PAGE_SIZE,
    }),
    [query, reasonFilter, page],
  );

  const { data, isLoading, isFetching, refetch } = useEmployeesArchive(params);
  const rows = useMemo(
    () => (data?.items ?? []).map((row) => normalizeEmployeeRecord(row)),
    [data],
  );
  const resultTotal = data?.total ?? 0;

  const { data: roster, isLoading: statsLoading } = useEmployeeStats<{
    resigned?: number;
  }>();
  const archivedTotal = roster?.resigned ?? 0;
  const undatedInResults = rows.filter((row: any) => !row.archivedOn).length;

  const filtersActive =
    Boolean(searchTerm.trim()) || reasonFilter !== ANY_REASON;
  const searchPending = searchTerm.trim() !== query;
  const rangeStart =
    resultTotal === 0 || rows.length === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min((page - 1) * PAGE_SIZE + rows.length, resultTotal);

  const handleRestore = async () => {
    if (!confirmTarget) return;
    try {
      setIsActionLoading(true);
      await restoreEmployee(confirmTarget.id);
      toast.success(t("empArch.restoreSuccess"));
      setConfirmTarget(null);
      invalidateEmployees();
    } catch (error) {
      const detail = (error as { response?: { data?: { detail?: unknown } } })
        ?.response?.data?.detail;
      toast.error(
        typeof detail === "string" ? detail : t("empArch.restoreFailed"),
      );
    } finally {
      setIsActionLoading(false);
    }
  };

  const clearFilters = () => {
    setSearchTerm("");
    setReasonFilter(ANY_REASON);
  };

  const toggleSelect = (id: string | number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  // The server already applied the search; this page is exactly that page.
  const allVisibleSelected =
    rows.length > 0 &&
    rows.every((row: any) => row.id != null && selectedIds.has(row.id));

  const toggleSelectVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      rows.forEach((row: any) => {
        if (row.id == null) return;
        if (allVisibleSelected) next.delete(row.id);
        else next.add(row.id);
      });
      return next;
    });
  };

  const clearSelection = () => setSelectedIds(new Set());

  /**
   * Bulk restore runs every selected id through the single-restore endpoint.
   * One failure must not abort the rest: allSettled reports who came back and
   * who did not, and the toasts say both when it is a partial result.
   */
  const handleBulkRestore = async () => {
    if (selectedIds.size === 0) return;
    const ids = [...selectedIds];
    try {
      setIsActionLoading(true);
      const results = await Promise.allSettled(
        ids.map((id) => restoreEmployee(id)),
      );
      const restored = results.filter(
        (result) => result.status === "fulfilled",
      ).length;
      const failed = results.length - restored;
      if (failed === 0) {
        toast.success(t("empArch.bulkRestoreSuccess", { count: restored }));
      } else {
        if (restored > 0) {
          toast.success(t("empArch.bulkRestoreSuccess", { count: restored }));
        }
        toast.error(t("empArch.bulkRestorePartial", { failed }));
      }
    } finally {
      setIsActionLoading(false);
      setBulkConfirmOpen(false);
      invalidateEmployees();
      clearSelection();
    }
  };

  const handleBulkExport = async () => {
    if (selectedIds.size === 0) return;
    try {
      setIsExporting(true);
      await downloadEmployeeExport({ ids: [...selectedIds] });
    } catch {
      toast.error(t("empArch.exportFailed"));
    } finally {
      setIsExporting(false);
    }
  };

  const tenureText = (hireDate?: string, archivedOn?: string) => {
    const tenure = tenureBetween(hireDate, archivedOn);
    if (!tenure) return null;
    return tenure.years > 0
      ? t("empArch.tenureYears", { years: tenure.years, months: tenure.months })
      : t("empArch.tenureMonths", { months: tenure.months });
  };

  return (
    <div className="erp-page space-y-5 pb-16">
      <ConfirmDialog
        open={!!confirmTarget}
        onOpenChange={(open) => !open && setConfirmTarget(null)}
        variant="info"
        title={t("empArch.restoreTitle")}
        confirmText={t("empArch.restoreConfirm")}
        description={t("empArch.restoreDescription", {
          name: confirmTarget?.fullName ?? "",
        })}
        onConfirm={handleRestore}
        loading={isActionLoading}
      />

      <ConfirmDialog
        open={bulkConfirmOpen}
        onOpenChange={(open) => !open && setBulkConfirmOpen(false)}
        variant="info"
        title={t("empArch.bulkRestoreTitle")}
        confirmText={t("empArch.restoreConfirm")}
        description={t("empArch.bulkRestoreConfirm", {
          count: selectedIds.size,
        })}
        onConfirm={handleBulkRestore}
        loading={isActionLoading}
      />

      <ArchiveExportDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        query={query}
      />

      <PageHeader
        title={t("empArch.title")}
        subtitle={t("empArch.subtitle")}
        badge={t("empArch.badge")}
        icon={Archive}
        actions={
          <Button
            variant="outline"
            onClick={() => navigate("/manager/hr")}
            className="h-10 rounded-lg border-line bg-raised px-4 text-xs font-semibold text-content-secondary hover:border-accent hover:text-content"
          >
            <Users size={15} className="ms-1.5" />
            {t("empArch.backToTeam")}
          </Button>
        }
      />

      {/* Slim summary, not stat cards: the archive is a list page. The
          undated count is this page only (the API has no aggregate for a
          column that predates the column itself), so it appears only when
          there is something to warn about. */}
      <div
        className="flex flex-wrap items-center gap-x-5 gap-y-1.5 rounded-xl border border-line bg-raised px-4 py-3 text-xs font-medium text-content-secondary"
        aria-live="polite"
      >
        <span>
          {t("empArch.statArchived")}:{" "}
          <strong className="font-bold tabular-nums text-content">
            {statsLoading ? "—" : archivedTotal}
          </strong>
        </span>
        <span>
          {t("empArch.statResults")}:{" "}
          <strong className="font-bold tabular-nums text-content">
            {isLoading ? "—" : resultTotal}
          </strong>
        </span>
        {undatedInResults > 0 && (
          <span
            className="inline-flex items-center gap-1.5 font-semibold text-warning"
            title={t("empArch.statUndatedHint")}
          >
            <CalendarClock size={14} aria-hidden="true" />
            {t("empArch.statUndated")}:{" "}
            <strong className="tabular-nums">{undatedInResults}</strong>
          </span>
        )}
      </div>

      <div className="flex flex-col gap-3 rounded-xl border border-line bg-raised p-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1 sm:max-w-sm">
            <Search
              size={16}
              aria-hidden="true"
              className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 text-content-tertiary"
            />
            <Input
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
              placeholder={t("empArch.searchPlaceholder")}
              aria-label={t("empArch.searchAria")}
              className="h-10 rounded-lg border-line bg-sunken ps-10 pe-10 text-sm font-semibold text-content placeholder:text-content-tertiary focus:border-accent focus:bg-raised"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm("")}
                aria-label={t("empArch.clearSearch")}
                className="absolute end-0.5 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-md text-content-tertiary hover:bg-sunken hover:text-content focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="archive-reason-filter" className="sr-only">
              {t("empArch.filterReason")}
            </label>
            <Select
              value={reasonFilter}
              onValueChange={(value) => setReasonFilter(String(value))}
            >
              <SelectTrigger
                id="archive-reason-filter"
                className="h-10 w-full rounded-lg border-line bg-sunken text-xs font-semibold text-content sm:w-44"
              >
                <SelectValue placeholder={t("empArch.filterReason")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY_REASON}>
                  {t("empArch.filterReasonAny")}
                </SelectItem>
                {ARCHIVE_REASON_VALUES.map((value) => (
                  <SelectItem key={value} value={value}>
                    {archiveReasonLabel(value, t)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {filtersActive && (
            <Button
              variant="ghost"
              size="sm"
              onClick={clearFilters}
              className="h-10 rounded-lg px-3 text-xs font-semibold text-content-secondary hover:text-content"
            >
              <X size={14} className="ms-1.5" aria-hidden="true" />
              {t("hr.clearFilters")}
            </Button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className="font-mono text-xs tabular-nums text-content-tertiary"
            aria-live="polite"
          >
            {searchPending
              ? t("hr.searchPending")
              : t("hr.showingRange", {
                  from: rangeStart,
                  to: rangeEnd,
                  total: resultTotal,
                })}
          </span>
          <Button
            variant="outline"
            onClick={() => setExportOpen(true)}
            className="h-10 rounded-lg border-line bg-raised px-4 text-xs font-semibold text-content-secondary hover:border-accent hover:text-content"
          >
            <Download size={15} className="ms-1.5" aria-hidden="true" />
            {t("empArch.exportButton")}
          </Button>
          <Button
            variant="outline"
            size="icon"
            onClick={() => void refetch()}
            disabled={isFetching}
            title={t("hr.refresh")}
            aria-label={t("hr.refresh")}
            className="h-10 w-10 rounded-lg border-line bg-raised text-content-secondary hover:text-content"
          >
            <RefreshCw
              size={15}
              className={cn(isFetching && "animate-spin")}
              aria-hidden="true"
            />
          </Button>
        </div>
      </div>

      {/* Select visible / bulk actions — only when there is something to act on. */}
      {rows.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-raised px-3 py-2 shadow-soft">
          <button
            type="button"
            onClick={toggleSelectVisible}
            aria-pressed={allVisibleSelected}
            aria-label={t("empArch.selectAllVisible")}
            className="flex cursor-pointer items-center gap-2 rounded-lg text-xs font-bold text-content-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          >
            <span className={selectionBoxClass(allVisibleSelected)}>
              {allVisibleSelected && <Check size={12} className="text-white" />}
            </span>
            {t("empArch.selectAllVisible")}
          </button>
          {selectedIds.size > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold tabular-nums text-content-secondary">
                {t("empArch.selectedCount", { count: selectedIds.size })}
              </span>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 rounded-lg px-2 text-[11px] text-success hover:bg-success-soft"
                onClick={() => setBulkConfirmOpen(true)}
                disabled={isActionLoading || isExporting}
              >
                <RotateCcw size={13} className="ms-1" />{" "}
                {t("empArch.bulkRestoreButton")}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-8 rounded-lg px-2 text-[11px] text-content-accent hover:bg-accent-soft"
                onClick={() => void handleBulkExport()}
                disabled={isActionLoading || isExporting}
              >
                <Download size={13} className="ms-1" />{" "}
                {t("empArch.bulkExportButton")}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                onClick={clearSelection}
                title={t("empArch.deselect")}
                aria-label={t("empArch.deselect")}
              >
                <X size={12} />
              </Button>
            </div>
          )}
        </div>
      )}

      {isLoading ? (
        <div className="space-y-2" role="status" aria-busy="true">
          {[1, 2, 3, 4].map((row) => (
            <div
              key={row}
              className="h-14 animate-pulse rounded-lg border border-line bg-sunken"
            />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <EmptyState
          variant="section"
          icon={Archive}
          title={
            filtersActive
              ? t("empArch.noResults")
              : t("empArch.emptyTitle")
          }
          message={
            filtersActive
              ? t("empArch.noResultsHint")
              : t("empArch.emptyMessage")
          }
          action={
            filtersActive ? (
              <Button
                variant="outline"
                onClick={clearFilters}
                className="rounded-lg font-semibold"
              >
                {t("hr.clearFilters")}
              </Button>
            ) : (
              // Truly-empty archive: point the owner at where it gets filled
              // (archiving someone from the team page), instead of a dead end.
              <Button
                variant="outline"
                onClick={() => navigate("/manager/hr")}
                className="rounded-lg font-semibold"
              >
                {t("empArch.goToTeam")}
              </Button>
            )
          }
        />
      ) : (
        <>
          <div className="overflow-hidden rounded-xl border border-line bg-raised">
            <div className="hidden overflow-x-auto custom-scrollbar lg:block">
              <table className="w-full text-sm">
                <thead className="sticky top-0 z-10">
                  <tr className="border-b border-line bg-sunken text-xs font-semibold uppercase tracking-[0.12em] text-content-tertiary">
                    <th scope="col" className="w-12 px-4 py-2.5">
                      <button
                        type="button"
                        onClick={toggleSelectVisible}
                        aria-pressed={allVisibleSelected}
                        aria-label={t("empArch.selectAllVisible")}
                        className={selectionBoxClass(allVisibleSelected)}
                      >
                        {allVisibleSelected && (
                          <Check size={12} className="text-white" />
                        )}
                      </button>
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-start">
                      {t("empArch.colDeparted")}
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-start">
                      {t("hr.employeeName")}
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-start">
                      {t("hr.phoneLabel")}
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-start">
                      {t("empArch.colReason")}
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-start">
                      {t("empArch.colTenure")}
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-center">
                      {t("hr.actions")}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-subtle">
                  {rows.map((emp: any) => {
                    const departed = formatEmployeeDate(
                      emp.archivedOn,
                      locale,
                    );
                    const tenure = tenureText(emp.hireDate, emp.archivedOn);
                    const reason = archiveReasonLabel(emp.archiveReason, t);
                    const isSelected =
                      emp.id != null && selectedIds.has(emp.id);
                    return (
                      <tr
                        key={emp.id}
                        className="transition-colors hover:bg-sunken/60"
                      >
                        <td className="px-4 py-2.5">
                          <button
                            type="button"
                            onClick={() =>
                              emp.id != null && toggleSelect(emp.id)
                            }
                            aria-pressed={isSelected}
                            aria-label={t("empArch.selectRow", {
                              name: emp.fullName,
                            })}
                            className={selectionBoxClass(isSelected)}
                          >
                            {isSelected && (
                              <Check size={12} className="text-white" />
                            )}
                          </button>
                        </td>
                        <td className="px-4 py-2.5">
                          {departed ? (
                            <span className="font-mono text-xs tabular-nums text-content">
                              {departed}
                            </span>
                          ) : (
                            <span
                              title={t("empArch.undatedTooltip")}
                              className="inline-flex items-center gap-1 rounded-md border border-warning-line bg-warning-bg px-1.5 py-0.5 text-xs font-semibold text-warning-content"
                            >
                              <HelpCircle size={11} aria-hidden="true" />
                              {t("empArch.undated")}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-2.5">
                            <EmployeePhoto
                              imageUrl={
                                emp.profileImageUrl || emp.profile_image_url
                              }
                              name={emp.fullName}
                              role={jobTitleLabel(emp.jobTitle, t)}
                              size="sm"
                              shape="circle"
                              hintMissing={false}
                            />
                            <div className="min-w-0">
                              <div className="truncate text-sm font-semibold text-content">
                                {emp.fullName}
                              </div>
                              <div className="text-xs font-medium text-content-tertiary">
                                {jobTitleLabel(emp.jobTitle, t)}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td
                          className="px-4 py-2.5 font-mono text-xs tabular-nums text-content-secondary"
                          dir="ltr"
                        >
                          {emp.phonePrimary || "—"}
                        </td>
                        <td className="px-4 py-2.5">
                          {reason ? (
                            <span
                              title={reason}
                              className="inline-flex max-w-[220px] truncate rounded-md border border-line bg-sunken px-2 py-0.5 text-xs font-semibold text-content-secondary"
                            >
                              {reason}
                            </span>
                          ) : (
                            <span className="text-xs font-medium text-content-tertiary">
                              {t("empArch.reasonUnrecorded")}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5">
                          <span className="font-mono text-xs tabular-nums text-content-secondary">
                            {tenure ?? t("empArch.tenureUnknown")}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() =>
                                emp.id != null &&
                                openEmployeeQuickView(emp.id as string | number)
                              }
                              className="h-10 w-10 rounded-lg text-content-tertiary hover:bg-sunken hover:text-accent"
                              title={t("hr.openFile")}
                              aria-label={t("hr.openFile")}
                            >
                              <Eye size={15} />
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setConfirmTarget(emp)}
                              className="h-10 rounded-lg border-line px-3 text-xs font-semibold text-content-secondary hover:border-accent hover:text-content"
                            >
                              <RotateCcw size={14} className="ms-1.5" />
                              {t("empArch.restoreButton")}
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile — the same facts, stacked */}
            <div className="divide-y divide-line-subtle lg:hidden">
              {rows.map((emp: any) => {
                const departed = formatEmployeeDate(emp.archivedOn, locale);
                const tenure = tenureText(emp.hireDate, emp.archivedOn);
                const reason = archiveReasonLabel(emp.archiveReason, t);
                const isSelected =
                  emp.id != null && selectedIds.has(emp.id);
                return (
                  <div
                    key={emp.id}
                    className={cn(
                      "p-4 transition-colors",
                      isSelected &&
                        "bg-accent-soft/10 ring-2 ring-inset ring-accent/40",
                    )}
                  >
                    <div className="flex items-start gap-3">
                      <button
                        type="button"
                        onClick={() =>
                          emp.id != null && toggleSelect(emp.id)
                        }
                        aria-pressed={isSelected}
                        aria-label={t("empArch.selectRow", {
                          name: emp.fullName,
                        })}
                        title={t("empArch.selectRow", {
                          name: emp.fullName,
                        })}
                        className={cn(selectionBoxClass(isSelected), "mt-0.5")}
                      >
                        {isSelected && (
                          <Check size={12} className="text-white" />
                        )}
                      </button>
                      <EmployeePhoto
                        imageUrl={emp.profileImageUrl || emp.profile_image_url}
                        name={emp.fullName}
                        role={jobTitleLabel(emp.jobTitle, t)}
                        size="sm"
                        shape="circle"
                        hintMissing={false}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-content">
                          {emp.fullName}
                        </div>
                        <div className="text-xs font-medium text-content-tertiary">
                          {jobTitleLabel(emp.jobTitle, t)}
                        </div>
                      </div>
                      <div className="text-end">
                        {departed ? (
                          <div className="font-mono text-xs tabular-nums text-content">
                            {departed}
                          </div>
                        ) : (
                          <div className="text-xs font-semibold text-warning">
                            {t("empArch.undated")}
                          </div>
                        )}
                        {tenure && (
                          <div className="text-xs font-medium text-content-tertiary">
                            {tenure}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <span
                        title={reason || t("empArch.reasonUnrecorded")}
                        className="min-w-0 truncate text-xs font-medium text-content-secondary"
                      >
                        {reason || t("empArch.reasonUnrecorded")}
                      </span>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() =>
                            emp.id != null &&
                            openEmployeeQuickView(emp.id as string | number)
                          }
                          className="h-10 w-10 rounded-lg text-content-tertiary hover:bg-sunken hover:text-accent"
                          title={t("hr.openFile")}
                          aria-label={t("hr.openFile")}
                        >
                          <Eye size={14} />
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setConfirmTarget(emp)}
                          className="h-10 rounded-lg text-xs font-semibold"
                        >
                          <RotateCcw size={13} className="ms-1" />
                          {t("empArch.restoreButton")}
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {resultTotal > PAGE_SIZE && (
            <div className="rounded-xl border border-line bg-raised px-2 py-2">
              <Pagination
                paginator={createPaginationState({
                  page,
                  size: PAGE_SIZE,
                  total: resultTotal,
                })}
                onPageChange={setPage}
                showSizeChanger={false}
                locale={locale.startsWith("ar") ? "ar" : "en"}
              />
            </div>
          )}
        </>
      )}

      {/* Why the rows are still here at all. The archive is the record of who
          worked in this salon; removing a person from it would take their
          invoices, payroll and attendance history with them. */}
      <div className="flex items-start gap-2 rounded-xl border border-line bg-sunken px-4 py-3 text-xs font-medium leading-relaxed text-content-tertiary">
        <CalendarClock size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
        <p>{t("empArch.archiveNeverDeletes")}</p>
      </div>
    </div>
  );
}

/**
 * The archive export dialog (HRA-02): format + column picker, nothing else.
 * No presets, no scheduling, no scope switch — the export is always the
 * current search, and the column list is the endpoint's own default order.
 * Sending no `columns` at all means "all of them", so a full selection is
 * sent as an empty param rather than a redundant list.
 */
function ArchiveExportDialog({
  open,
  onOpenChange,
  query,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The debounced search term; empty string means no scope filter. */
  query: string;
}) {
  const { t } = useTranslation("owner");
  const [format, setFormat] = useState<"excel" | "csv">("excel");
  const [columns, setColumns] = useState<string[]>([...ALL_EXPORT_COLUMNS]);

  // Every opening starts from the safe default: all columns, Excel.
  useEffect(() => {
    if (open) {
      setFormat("excel");
      setColumns([...ALL_EXPORT_COLUMNS]);
    }
  }, [open]);

  // Keep the server's default order regardless of toggle order.
  const orderedColumns = ALL_EXPORT_COLUMNS.filter((key) =>
    columns.includes(key),
  );
  const allSelected = orderedColumns.length === ALL_EXPORT_COLUMNS.length;

  const toggleColumn = (key: string) => {
    setColumns((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key],
    );
  };

  const handleDownload = () => {
    // Never send an empty column list — the endpoint would produce an empty file.
    if (orderedColumns.length === 0) return;
    const params: Record<string, unknown> = {
      ...(query ? { q: query } : {}),
      ...(allSelected ? {} : { columns: orderedColumns.join(",") }),
    };
    if (format === "excel") {
      void exportService.downloadExcel(
        "/exports/employees/archive/excel",
        "employees_archive",
        params,
      );
    } else {
      void exportService.downloadCsv(
        "/exports/employees/archive/csv",
        "employees_archive",
        params,
      );
    }
    onOpenChange(false);
  };

  const optionButtonClass = (selected: boolean) =>
    cn(
      "h-8 rounded-lg px-2.5 text-[11px] font-black transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/60",
      selected
        ? "bg-raised text-content-accent shadow-soft"
        : "text-content-tertiary hover:text-content",
    );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg overflow-hidden rounded-3xl border-line bg-raised p-0 text-content">
        <DialogHeader className="border-b border-line bg-sunken/60 p-5 text-start sm:p-6">
          <DialogTitle className="font-display text-lg font-black">
            {t("empArch.exportTitle")}
          </DialogTitle>
          <DialogDescription className="text-xs font-bold text-content-tertiary">
            {t("empArch.exportDesc")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 p-5 sm:p-6">
          <div>
            <h3 className="mb-2 text-[11px] font-black uppercase tracking-[0.14em] text-content-tertiary">
              {t("empArch.exportFormat")}
            </h3>
            <div
              className="inline-flex rounded-xl border border-line bg-sunken p-1"
              role="radiogroup"
              aria-label={t("empArch.exportFormat")}
            >
              {(["excel", "csv"] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={format === option}
                  onClick={() => setFormat(option)}
                  className={optionButtonClass(format === option)}
                >
                  {option === "excel" ? "Excel" : "CSV"}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[11px] font-black uppercase tracking-[0.14em] text-content-tertiary">
                {t("empArch.exportColumns")}
              </h3>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setColumns([...ALL_EXPORT_COLUMNS])}
                  className="rounded-md px-2 py-1 text-[11px] font-black text-content-secondary transition-colors hover:text-content-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/60"
                >
                  {t("empArch.exportSelectAll")}
                </button>
                <button
                  type="button"
                  onClick={() => setColumns([])}
                  className="rounded-md px-2 py-1 text-[11px] font-black text-content-secondary transition-colors hover:text-content-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/60"
                >
                  {t("empArch.exportClearAll")}
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {ARCHIVE_EXPORT_COLUMNS.map((column) => {
                const selected = columns.includes(column.key);
                return (
                  <button
                    key={column.key}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleColumn(column.key)}
                    className={cn(
                      "rounded-full border px-2.5 py-1 text-[11px] font-black transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/60",
                      selected
                        ? "border-line-accent bg-accent-soft text-content-accent"
                        : "border-line bg-sunken text-content-secondary hover:border-line-strong hover:text-content",
                    )}
                  >
                    {t(column.labelKey)}
                  </button>
                );
              })}
            </div>
          </div>

          <p className="text-[11px] font-bold text-content-tertiary">
            {t("empArch.exportScopeHint")}
          </p>
        </div>

        <DialogFooter className="gap-2 border-t border-line bg-sunken/50 p-4 sm:px-6">
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="h-11 flex-1 rounded-xl font-black"
          >
            {t("empArch.exportCancel")}
          </Button>
          <Button
            onClick={handleDownload}
            disabled={orderedColumns.length === 0}
            className="h-11 flex-1 rounded-xl bg-accent font-black text-white hover:bg-accent-strong"
          >
            <Download size={14} className="me-1.5" aria-hidden="true" />
            {t("empArch.exportDownload")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

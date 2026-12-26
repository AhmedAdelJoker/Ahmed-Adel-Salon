import { useMemo, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { useNavigate } from "react-router-dom";
import { toast } from "react-hot-toast";
import {
  Archive,
  CalendarOff,
  DollarSign,
  Download,
  Eye,
  Pencil,
  Plus,
  RotateCcw,
  Users,
  X,
} from "lucide-react";
import { useUI } from "@/context/UIContext";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PremiumCard } from "@/components/shared/PremiumUI";
import { EmptyState } from "@/components/shared/EmptyState";
import { EmployeePhoto } from "@/components/shared/EmployeePhoto";
import { Switch } from "@/components/ui/switch";
import { useTranslation } from "react-i18next";
import { businessSettingsService } from "@/services/businessSettingsService";
import {
  useBusinessSettingsQuery,
  useInvalidateBusinessSettings,
} from "@/features/business-settings/hooks/useBusinessSettingsQuery";
import { useBulkSelection } from "@/features/hr/hooks/useBulkSelection";
import {
  readHideSalariesInHr,
  useCanManageSalaryPrivacy,
  useHideSalaries,
} from "@/features/hr/hooks/useHideSalaries";
import { getIntlLocale } from "@/lib/format/locale";
import {
  employmentTypeLabel,
  formatEmployeeDate,
  formatEmployeeMoney,
  jobTitleLabel,
} from "@/features/hr/utils/helpers";
import type { EmployeeRecord } from "@/types/employee";
import type { TranslateFn } from "@/i18n";

/**
 * Status chip for the team list: active (green), on vacation (amber — still on
 * the team, one tap from coming back), and a muted fallback.
 */
const statusMeta = (status?: string) => {
  if (status === "active") {
    return {
      chip: "border-success-line bg-success-bg text-success-content",
      dot: "bg-success",
    };
  }
  if (status === "suspended") {
    return {
      chip: "border-warning-line bg-warning-bg text-warning-content",
      dot: "bg-warning",
    };
  }
  return {
    chip: "border-line bg-sunken text-content-tertiary",
    dot: "bg-content-tertiary",
  };
};

/**
 * Where this person can actually be reached: the till, the booking site, both,
 * or neither.
 *
 * Shown because it is the thing a green "نشط" chip cannot tell the owner. An
 * employee who came back out of the archive used to read as active here while
 * being invisible at the till and on the booking site — the two switches had
 * been wiped on the way out and the old restore never put them back.
 */
function VisibilityCell({
  showInPos,
  showInBooking,
  t,
}: {
  showInPos: boolean;
  showInBooking: boolean;
  t: TranslateFn;
}) {
  const parts = [
    { key: "pos", on: showInPos, label: t("hr.rolePos") },
    { key: "booking", on: showInBooking, label: t("hr.roleBooking") },
  ];
  return (
    <div className="flex items-center gap-1.5">
      {parts.map((part) => (
        <span
          key={part.key}
          title={t(part.on ? "hr.visibleIn" : "hr.hiddenFrom", {
            what: part.label,
          })}
          className={
            part.on
              ? "inline-flex items-center gap-1 rounded-md border border-line bg-raised px-1.5 py-0.5 text-xs font-semibold text-content-secondary"
              : "inline-flex items-center gap-1 rounded-md border border-line bg-sunken px-1.5 py-0.5 text-xs font-semibold text-content-tertiary line-through"
          }
        >
          <span
            aria-hidden="true"
            className={
              part.on
                ? "h-1.5 w-1.5 rounded-full bg-success"
                : "h-1.5 w-1.5 rounded-full bg-content-disabled"
            }
          />
          {part.label}
        </span>
      ))}
    </div>
  );
}

/**
 * F-10 privacy toggle — fallback placement (documented choice).
 *
 * The settings shell has no HR/privacy section, and the attendance policy
 * dialog persists to a different backend domain (barber-presence), so the
 * owner/admin switch lives at the top of the roster card — right where the
 * masking it controls is visible. It writes through the shared
 * business-settings service (the shop-domain PATCH, the endpoint whose
 * contract carries `hide_salaries_in_hr`) and invalidates the shared
 * settings query, so the tables re-mask without a reload. Owner/admin only:
 * the caller gates rendering with `useCanManageSalaryPrivacy`, and the
 * backend gates the write the same way.
 */
function HideSalariesToggle() {
  const { t } = useTranslation("owner");
  const settingsQuery = useBusinessSettingsQuery();
  const invalidateSettings = useInvalidateBusinessSettings();
  const [saving, setSaving] = useState(false);
  const enabled = readHideSalariesInHr(settingsQuery.data);

  const handleToggle = async (next: boolean) => {
    setSaving(true);
    try {
      await businessSettingsService.updateShop({ hide_salaries_in_hr: next });
      invalidateSettings();
    } catch {
      toast.error(t("settings.hideSalariesInHrSaveFailed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex items-center justify-between gap-3 border-b border-line bg-sunken/40 px-4 py-2.5">
      <div className="min-w-0">
        <p className="text-sm font-bold text-content">
          {t("settings.hideSalariesInHr")}
        </p>
        <p className="mt-0.5 text-xs font-medium text-content-tertiary">
          {t("settings.hideSalariesInHrHint")}
        </p>
      </div>
      <Switch
        checked={enabled}
        onCheckedChange={(checked: boolean) => void handleToggle(checked)}
        disabled={saving || settingsQuery.isPending}
        aria-label={t("settings.hideSalariesInHr")}
      />
    </div>
  );
}

/**
 * The roster as a dense table.
 *
 * Same facts as the cards, not a different subset: translated title and
 * employment type, a real local date instead of raw ISO, salary and commission
 * in one column, and the visibility switches the owner needs when someone
 * returns from leave.
 */
export default function EmployeeTable({
  employees,
  onEdit,
  onDelete,
  onArchive,
  hasActiveFilters = false,
  onClearFilters,
  onCreate,
  onBulkArchive,
  onBulkExport,
  selectionResetKey,
}: {
  employees: EmployeeRecord[];
  onEdit: (emp: any) => void;
  onDelete: (emp: any) => void;
  onArchive: (emp: any) => void;
  hasActiveFilters?: boolean;
  onClearFilters?: () => void;
  onCreate?: () => void;
  onBulkArchive?: (employees: EmployeeRecord[]) => void;
  onBulkExport?: (employees: EmployeeRecord[]) => void;
  /** Change to clear the selection (filter/page change, after a bulk op). */
  selectionResetKey?: string | number;
}) {
  const { t, i18n } = useTranslation("owner");
  const language = i18n.resolvedLanguage || i18n.language || "ar";
  const locale = getIntlLocale(language);
  const navigate = useNavigate();
  const { openEmployeeQuickView } = useUI();
  const reduceMotion = useReducedMotion();

  // F-10 privacy: mask salary cells for non-owner/admin viewers when the
  // owner enabled the setting; the toggle itself is owner/admin only. Both
  // hooks fail open when their providers are absent (embedded renders).
  const { salaryHidden } = useHideSalaries();
  const canToggleSalaryPrivacy = useCanManageSalaryPrivacy();

  // Bulk selection survives paging (ids + row snapshots), and is cleared by
  // the parent changing `selectionResetKey` — a new filter/page, or after a
  // bulk action has been applied to the freshly refetched roster.
  const {
    selected,
    selectedList,
    toggleOne: toggleEmployee,
    selectMany,
    deselectMany,
    clear: clearSelection,
  } = useBulkSelection(selectionResetKey);
  const pageIds = useMemo(
    () =>
      employees
        .filter((e) => e.id != null)
        .map((e) => String(e.id)),
    [employees],
  );
  const allPageSelected =
    pageIds.length > 0 && pageIds.every((id) => !!selected[id]);
  const toggleAllOnPage = () => {
    if (allPageSelected) deselectMany(employees);
    else selectMany(employees);
  };

  const statusLabel = (status?: string) =>
    status === "active"
      ? t("hr.statusActive")
      : status === "suspended"
        ? t("hr.statusSuspended")
        : t("hr.statusArchived");

  const startedText = (hireDate?: string) => {
    const formatted = formatEmployeeDate(hireDate, locale);
    return formatted ? t("hr.startedOn", { date: formatted }) : null;
  };

  const enterProps = reduceMotion
    ? { initial: false as const }
    : { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 } };

  if (employees.length === 0) {
    return (
      <motion.div {...enterProps}>
        <EmptyState
          variant="section"
          icon={Users}
          title={hasActiveFilters ? t("hr.noResultsTitle") : t("hr.noTeamTitle")}
          message={hasActiveFilters ? t("hr.noResultsHint") : t("hr.noTeamHint")}
          action={
            hasActiveFilters && onClearFilters ? (
              <Button
                variant="outline"
                onClick={onClearFilters}
                className="rounded-lg font-semibold"
              >
                {t("hr.clearFilters")}
              </Button>
            ) : onCreate ? (
              <Button
                onClick={onCreate}
                className="rounded-lg bg-accent-600 font-semibold text-white"
              >
                <Plus size={16} className="ms-1.5" /> {t("hr.addEmployee")}
              </Button>
            ) : undefined
          }
        />
      </motion.div>
    );
  }

  return (
    <motion.div {...enterProps}>
      <PremiumCard noPadding className="overflow-hidden">
        {canToggleSalaryPrivacy && <HideSalariesToggle />}
        {selectedList.length > 0 && (onBulkArchive || onBulkExport) && (
          <div className="flex flex-wrap items-center gap-2 border-b border-line bg-sunken px-4 py-2.5">
            <span className="text-sm font-bold text-content">
              {t("hr.bulkSelected", { count: selectedList.length })}
            </span>
            <div className="ms-auto flex items-center gap-2">
              {onBulkExport && (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-10 rounded-lg"
                  onClick={() => onBulkExport(selectedList)}
                >
                  <Download size={15} className="ms-1.5" aria-hidden="true" />
                  {t("hr.bulkExport")}
                </Button>
              )}
              {onBulkArchive && (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-10 rounded-lg border-danger-line text-danger hover:bg-danger-bg"
                  onClick={() => onBulkArchive(selectedList)}
                >
                  <Archive size={15} className="ms-1.5" aria-hidden="true" />
                  {t("hr.bulkArchive")}
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon"
                className="h-10 w-10"
                aria-label={t("hr.clearSelection")}
                title={t("hr.clearSelection")}
                onClick={clearSelection}
              >
                <X size={16} aria-hidden="true" />
              </Button>
            </div>
          </div>
        )}
        <div className="hidden overflow-x-auto custom-scrollbar lg:block">
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-sunken">
              <TableRow className="border-b border-line bg-sunken text-xs font-semibold uppercase tracking-[0.12em] text-content-tertiary">
                <TableHead scope="col" className="w-12 px-2 py-2.5 text-xs text-content-secondary">
                  <label className="flex h-10 w-10 cursor-pointer items-center justify-center">
                    <span className="sr-only">{t("hr.selectAllOnPage")}</span>
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-accent"
                      checked={allPageSelected}
                      onChange={toggleAllOnPage}
                    />
                  </label>
                </TableHead>
                <TableHead scope="col" className="px-4 py-2.5 text-xs text-content-secondary">
                  {t("hr.employeeName")}
                </TableHead>
                <TableHead scope="col" className="px-4 py-2.5 text-xs text-content-secondary">
                  {t("hr.jobTitle")}
                </TableHead>
                <TableHead scope="col" className="px-4 py-2.5 text-xs text-content-secondary">
                  {t("hr.phoneLabel")}
                </TableHead>
                <TableHead scope="col" className="px-4 py-2.5 text-xs text-content-secondary">
                  {t("hr.statusLabel")}
                </TableHead>
                <TableHead scope="col" className="px-4 py-2.5 text-xs text-content-secondary">
                  {t("hr.reachableThrough")}
                </TableHead>
                <TableHead scope="col" className="px-4 py-2.5 text-end text-xs text-content-secondary">
                  {t("hr.salaryLabel")}
                </TableHead>
                <TableHead scope="col" className="px-4 py-2.5 text-center text-xs text-content-secondary">
                  {t("hr.actions")}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="divide-y divide-line-subtle">
              {employees.map((emp) => {
                const status = statusMeta(emp.status);
                const started = startedText(emp.hireDate as string);
                const job = jobTitleLabel(emp.jobTitle, t);
                return (
                  <TableRow
                    key={emp.id}
                    className="transition-colors hover:bg-sunken/60"
                  >
                    <TableCell className="px-2 py-2.5">
                      <label className="flex h-10 w-10 cursor-pointer items-center justify-center">
                        <span className="sr-only">
                          {t("hr.selectEmployee", { name: emp.fullName })}
                        </span>
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-accent"
                          checked={emp.id != null && !!selected[String(emp.id)]}
                          onChange={() => toggleEmployee(emp)}
                        />
                      </label>
                    </TableCell>
                    <TableCell className="px-4 py-2.5">
                      <div className="flex items-center gap-2.5">
                        <EmployeePhoto
                          imageUrl={
                            emp.profileImageUrl || emp.profile_image_url
                          }
                          name={emp.fullName}
                          role={job}
                          size="sm"
                          shape="circle"
                        />
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold text-content">
                            {emp.fullName}
                          </div>
                          {started && (
                            <div className="text-xs font-medium text-content-tertiary">
                              {started}
                            </div>
                          )}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="px-4 py-2.5">
                      <Badge
                        variant="outline"
                        className="rounded-md border-line bg-sunken text-xs font-semibold text-content-secondary"
                      >
                        {job}
                      </Badge>
                      {emp.employmentType && (
                        <div className="mt-1 text-xs font-medium text-content-tertiary">
                          {employmentTypeLabel(emp.employmentType, t)}
                        </div>
                      )}
                    </TableCell>
                    <TableCell
                      className="px-4 py-2.5 font-mono text-xs tabular-nums text-content-secondary"
                      dir="ltr"
                    >
                      {emp.phonePrimary || "—"}
                    </TableCell>
                    <TableCell className="px-4 py-2.5">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-semibold ${status.chip}`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${status.dot}`}
                        />
                        {statusLabel(emp.status)}
                      </span>
                    </TableCell>
                    <TableCell className="px-4 py-2.5">
                      <VisibilityCell
                        showInPos={emp.showInPos !== false}
                        showInBooking={emp.showInBooking !== false}
                        t={t}
                      />
                    </TableCell>
                    <TableCell className="px-4 py-2.5 text-end">
                      {salaryHidden ? (
                        <span
                          className="text-xs font-semibold text-content-tertiary"
                          title={t("hr.salaryHiddenHint")}
                        >
                          {t("hr.salaryHidden")}
                        </span>
                      ) : (
                        <>
                          <div className="font-mono text-xs font-semibold tabular-nums text-content">
                            {formatEmployeeMoney(
                              emp.baseSalary,
                              locale,
                              language,
                            )}
                          </div>
                          <div
                            className="text-xs font-medium tabular-nums text-content-tertiary"
                            title={t("hr.commissionLabel")}
                          >
                            {emp.commissionRate ?? 0}%
                          </div>
                        </>
                      )}
                    </TableCell>
                    <TableCell className="px-4 py-2.5">
                      <div className="flex items-center justify-center gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() =>
                            emp.id != null && openEmployeeQuickView(emp.id as string | number)
                          }
                          className="h-10 w-10 rounded-md text-content-tertiary hover:text-accent"
                          title={t("hr.openFile")}
                          aria-label={t("hr.openFile")}
                        >
                          <Eye size={15} />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => onEdit(emp)}
                          className="h-10 w-10 rounded-md text-content-tertiary hover:text-content"
                          title={t("hr.edit")}
                          aria-label={t("hr.edit")}
                        >
                          <Pencil size={15} />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() =>
                            emp.id !== undefined &&
                            emp.id !== null &&
                            navigate(`/owner/payroll?employeeId=${emp.id}`)
                          }
                          className="h-10 w-10 rounded-md text-success hover:bg-success-bg"
                          title={t("hr.payrollSheet")}
                          aria-label={t("hr.payrollSheet")}
                        >
                          <DollarSign size={15} />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => onDelete(emp)}
                          className={
                            emp.status === "active"
                              ? "h-10 w-10 rounded-md text-warning hover:bg-warning-bg"
                              : "h-10 w-10 rounded-md text-success hover:bg-success-bg"
                          }
                          title={
                            emp.status === "active"
                              ? t("hr.leaveConfirm")
                              : t("hr.returnConfirm")
                          }
                          aria-label={
                            emp.status === "active"
                              ? t("hr.leaveConfirm")
                              : t("hr.returnConfirm")
                          }
                        >
                          {emp.status === "active" ? (
                            <CalendarOff size={15} />
                          ) : (
                            <RotateCcw size={15} />
                          )}
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => onArchive(emp)}
                          className="h-10 w-10 rounded-md text-danger hover:bg-danger-bg"
                          title={t("hr.archiveTitle")}
                          aria-label={t("hr.archiveTitle")}
                        >
                          <Archive size={15} />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>

        {/* Mobile — the same decision data, stacked */}
        <div className="grid grid-cols-1 gap-3 p-3 lg:hidden">
          {employees.map((emp) => {
            const status = statusMeta(emp.status);
            const started = startedText(emp.hireDate as string);
            const job = jobTitleLabel(emp.jobTitle, t);
            return (
              <div
                key={emp.id}
                className="rounded-xl border border-line bg-raised p-4"
              >
                <div className="flex items-start gap-3">
                  <EmployeePhoto
                    imageUrl={emp.profileImageUrl || emp.profile_image_url}
                    name={emp.fullName}
                    role={job}
                    size="sm"
                    shape="circle"
                    hintMissing={false}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-content">
                      {emp.fullName}
                    </div>
                    <div className="mt-0.5 text-xs font-medium text-content-tertiary">
                      {job}
                      {emp.employmentType
                        ? ` · ${employmentTypeLabel(emp.employmentType, t)}`
                        : ""}
                      {started ? ` · ${started}` : ""}
                    </div>
                  </div>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs font-semibold ${status.chip}`}
                  >
                    {statusLabel(emp.status)}
                  </span>
                </div>
                <div className="mt-3 flex items-center justify-between gap-2">
                  <VisibilityCell
                    showInPos={emp.showInPos !== false}
                    showInBooking={emp.showInBooking !== false}
                    t={t}
                  />
                  {salaryHidden ? (
                    <span
                      className="text-end text-xs font-semibold text-content-tertiary"
                      title={t("hr.salaryHiddenHint")}
                    >
                      {t("hr.salaryHidden")}
                    </span>
                  ) : (
                    <span className="text-end font-mono text-xs font-semibold tabular-nums text-content">
                      {formatEmployeeMoney(emp.baseSalary, locale, language)}
                      <span className="block text-xs font-medium text-content-tertiary">
                        {emp.commissionRate ?? 0}%
                      </span>
                    </span>
                  )}
                </div>
                <div className="mt-3 flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="rounded-lg font-semibold"
                    onClick={() =>
                      emp.id != null && openEmployeeQuickView(emp.id as string | number)
                    }
                    title={t("hr.openFile")}
                    aria-label={t("hr.openFile")}
                  >
                    <Eye size={14} />
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="flex-1 rounded-lg font-semibold"
                    onClick={() => onEdit(emp)}
                  >
                    <Pencil size={14} className="ms-1" /> {t("hr.edit")}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className={
                      emp.status === "active"
                        ? "rounded-lg text-warning"
                        : "rounded-lg text-success"
                    }
                    onClick={() => onDelete(emp)}
                    title={
                      emp.status === "active"
                        ? t("hr.leaveConfirm")
                        : t("hr.returnConfirm")
                    }
                    aria-label={
                      emp.status === "active"
                        ? t("hr.leaveConfirm")
                        : t("hr.returnConfirm")
                    }
                  >
                    {emp.status === "active" ? (
                      <CalendarOff size={14} />
                    ) : (
                      <RotateCcw size={14} />
                    )}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="rounded-lg text-danger"
                    onClick={() => onArchive(emp)}
                    title={t("hr.archiveTitle")}
                    aria-label={t("hr.archiveTitle")}
                  >
                    <Archive size={14} />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </PremiumCard>
    </motion.div>
  );
}

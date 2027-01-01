import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Clock3, Download, Save, Trash2 } from "lucide-react";
import toast from "react-hot-toast";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/core/utils";
import exportService from "@/services/exportService";
import payrollService from "@/services/payrollService";

/**
 * Archive export builder: column picker, format and scope, with named
 * presets persisted locally (this browser) for one-click re-exports.
 * Scheduling stays with the report-schedule system; a preset here is the
 * saved recipe (columns + format + scope) the scheduled job would run.
 */

export const PAYROLL_EXPORT_COLUMNS = [
  { key: "employee", labelKey: "payrollArch.thEmployee" },
  { key: "role", labelKey: "payrollArch.colRole" },
  { key: "month", labelKey: "payrollArch.colMonth" },
  { key: "year", labelKey: "payrollArch.colYear" },
  { key: "base_salary", labelKey: "payrollArch.baseSalary" },
  { key: "commission", labelKey: "payrollArch.commission" },
  { key: "bonus", labelKey: "payrollArch.bonuses" },
  { key: "deductions", labelKey: "payrollArch.deductions" },
  { key: "advances", labelKey: "payrollArch.colAdvances" },
  { key: "net", labelKey: "payrollArch.net" },
  { key: "status", labelKey: "payrollArch.thStatus" },
  { key: "payment_method", labelKey: "payrollArch.colPaymentMethod" },
  { key: "payment_date", labelKey: "payrollArch.paidDate" },
] as const;

const DEFAULT_EXPORT_COLUMNS = PAYROLL_EXPORT_COLUMNS.map((column) => column.key).filter(
  (key) => key !== "role" && key !== "payment_method",
);

const PRESETS_STORAGE_KEY = "payroll-archive-export-presets";

interface ExportPreset {
  name: string;
  columns: string[];
  format: "excel" | "csv";
  scope: "all" | "selected";
}

function loadPresets(): ExportPreset[] {
  try {
    const raw = localStorage.getItem(PRESETS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function savePresets(presets: ExportPreset[]) {
  try {
    localStorage.setItem(PRESETS_STORAGE_KEY, JSON.stringify(presets));
  } catch {
    // Storage unavailable (private mode): presets simply do not persist.
  }
}

export function PayrollExportBuilder({
  open,
  onOpenChange,
  baseParams,
  selectedIds,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Filter params of the archive screen (already without limit/cursor). */
  baseParams: Record<string, unknown>;
  selectedIds: string[];
}) {
  const { t } = useTranslation("owner");
  const [columns, setColumns] = useState<string[]>([...DEFAULT_EXPORT_COLUMNS]);
  const [format, setFormat] = useState<"excel" | "csv">("excel");
  const [scope, setScope] = useState<"all" | "selected">("all");
  const [presets, setPresets] = useState<ExportPreset[]>([]);
  const [presetName, setPresetName] = useState("");
  const [scheduleFrequency, setScheduleFrequency] = useState("monthly");
  const [scheduleChannel, setScheduleChannel] = useState("notification");
  const [schedulePhone, setSchedulePhone] = useState("");
  const [scheduling, setScheduling] = useState(false);

  useEffect(() => {
    if (open) setPresets(loadPresets());
  }, [open]);

  const toggleColumn = (key: string) => {
    setColumns((prev) => (prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]));
  };

  const applyPreset = (preset: ExportPreset) => {
    setColumns(preset.columns);
    setFormat(preset.format);
    setScope(preset.scope);
  };

  const persistPreset = () => {
    const name = presetName.trim();
    if (!name || columns.length === 0) return;
    const next = [...presets.filter((preset) => preset.name !== name), { name, columns, format, scope }];
    setPresets(next);
    savePresets(next);
    setPresetName("");
  };

  const deletePreset = (name: string) => {
    const next = presets.filter((preset) => preset.name !== name);
    setPresets(next);
    savePresets(next);
  };

  const handleSchedule = async () => {
    if (columns.length === 0 || scheduling) return;
    setScheduling(true);
    try {
      const exportParams: Record<string, unknown> = {
        ...baseParams,
        columns: columns.join(","),
        format,
      };
      if (scope === "selected" && selectedIds.length > 0) {
        exportParams.ids = selectedIds.join(",");
      }
      await payrollService.createReportSchedule({
        name: presetName.trim() || t("payrollArch.scheduleDefaultName"),
        frequency: scheduleFrequency,
        channel: scheduleChannel,
        target_phone: scheduleChannel === "notification" ? null : schedulePhone.trim() || null,
        report_type: "payroll_archive",
        export_params: exportParams,
      });
      toast.success(t("payrollArch.scheduleCreated"));
      onOpenChange(false);
    } catch {
      toast.error(t("payrollArch.scheduleFailed"));
    } finally {
      setScheduling(false);
    }
  };

  const handleDownload = () => {
    if (columns.length === 0) return;
    const params: Record<string, unknown> = { ...baseParams, columns: columns.join(",") };
    if (scope === "selected" && selectedIds.length > 0) {
      params.ids = selectedIds.join(",");
    }
    if (format === "excel") {
      exportService.downloadExcel("/exports/payroll/archive/excel", "payroll_archive", params);
    } else {
      exportService.downloadCsv("/exports/payroll/archive/csv", "payroll_archive", params);
    }
    onOpenChange(false);
  };

  const optionButtonClass = (selected: boolean) =>
    cn(
      "h-8 rounded-lg px-2.5 text-[11px] font-black transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/60",
      selected ? "bg-raised text-content-accent shadow-soft" : "text-content-tertiary hover:text-content",
    );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg overflow-hidden rounded-3xl border-line bg-raised p-0 text-content">
        <DialogHeader className="border-b border-line bg-sunken/60 p-5 text-start sm:p-6">
          <DialogTitle className="font-display text-lg font-black">{t("payrollArch.exportBuilderTitle")}</DialogTitle>
          <DialogDescription className="text-xs font-bold text-content-tertiary">
            {t("payrollArch.exportBuilderDesc")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 p-5 sm:p-6">
          <div>
            <h3 className="mb-2 text-[11px] font-black uppercase tracking-[0.14em] text-content-tertiary">
              {t("payrollArch.exportFormat")}
            </h3>
            <div className="inline-flex rounded-xl border border-line bg-sunken p-1" role="radiogroup" aria-label={t("payrollArch.exportFormat")}>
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
            <h3 className="mb-2 text-[11px] font-black uppercase tracking-[0.14em] text-content-tertiary">
              {t("payrollArch.exportScope")}
            </h3>
            <div className="inline-flex rounded-xl border border-line bg-sunken p-1" role="radiogroup" aria-label={t("payrollArch.exportScope")}>
              <button
                type="button"
                role="radio"
                aria-checked={scope === "all"}
                onClick={() => setScope("all")}
                className={optionButtonClass(scope === "all")}
              >
                {t("payrollArch.exportScopeAll")}
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={scope === "selected"}
                disabled={selectedIds.length === 0}
                onClick={() => setScope("selected")}
                className={cn(optionButtonClass(scope === "selected"), "disabled:opacity-40")}
              >
                {t("payrollArch.exportScopeSelected", { count: selectedIds.length })}
              </button>
            </div>
          </div>

          <div>
            <h3 className="mb-2 text-[11px] font-black uppercase tracking-[0.14em] text-content-tertiary">
              {t("payrollArch.exportColumns")}
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {PAYROLL_EXPORT_COLUMNS.map((column) => {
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

          <div>
            <h3 className="mb-2 text-[11px] font-black uppercase tracking-[0.14em] text-content-tertiary">
              {t("payrollArch.exportPresets")}
            </h3>
            {presets.length > 0 ? (
              <div className="mb-2 flex flex-wrap gap-1.5">
                {presets.map((preset) => (
                  <span
                    key={preset.name}
                    className="inline-flex items-center gap-1 rounded-full border border-line bg-sunken py-0.5 ps-2.5 pe-1 text-[11px] font-black text-content-secondary"
                  >
                    <button type="button" onClick={() => applyPreset(preset)} className="hover:text-content">
                      {preset.name}
                    </button>
                    <button
                      type="button"
                      onClick={() => deletePreset(preset.name)}
                      aria-label={t("payrollArch.deletePreset", { name: preset.name })}
                      className="flex h-5 w-5 items-center justify-center rounded-full text-content-tertiary transition-colors hover:bg-danger-bg hover:text-danger-content"
                    >
                      <Trash2 size={10} aria-hidden />
                    </button>
                  </span>
                ))}
              </div>
            ) : (
              <p className="mb-2 text-[11px] font-bold text-content-tertiary">{t("payrollArch.noPresets")}</p>
            )}
            <div className="flex gap-2">
              <Input
                value={presetName}
                onChange={(event) => setPresetName(event.target.value)}
                placeholder={t("payrollArch.presetNamePlaceholder")}
                aria-label={t("payrollArch.presetNamePlaceholder")}
                className="h-9 rounded-xl border-line bg-sunken font-bold"
              />
              <Button
                type="button"
                variant="outline"
                onClick={persistPreset}
                disabled={!presetName.trim() || columns.length === 0}
                className="h-9 shrink-0 rounded-xl px-3 text-[11px] font-black"
              >
                <Save size={13} className="me-1.5" aria-hidden />
                {t("payrollArch.savePreset")}
              </Button>
            </div>
          </div>

          <div>
            <h3 className="mb-2 text-[11px] font-black uppercase tracking-[0.14em] text-content-tertiary">
              {t("payrollArch.scheduleTitle")}
            </h3>
            <div className="grid grid-cols-2 gap-2">
              <Select value={scheduleFrequency} onValueChange={setScheduleFrequency}>
                <SelectTrigger aria-label={t("payrollArch.scheduleFrequency")} className="h-9 rounded-xl border-line bg-sunken font-bold">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="daily">{t("payrollArch.freqDaily")}</SelectItem>
                  <SelectItem value="weekly">{t("payrollArch.freqWeekly")}</SelectItem>
                  <SelectItem value="monthly">{t("payrollArch.freqMonthly")}</SelectItem>
                </SelectContent>
              </Select>
              <Select value={scheduleChannel} onValueChange={setScheduleChannel}>
                <SelectTrigger aria-label={t("payrollArch.scheduleChannel")} className="h-9 rounded-xl border-line bg-sunken font-bold">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="notification">{t("payrollArch.channelNotification")}</SelectItem>
                  <SelectItem value="whatsapp">{t("payrollArch.channelWhatsapp")}</SelectItem>
                  <SelectItem value="both">{t("payrollArch.channelBoth")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {scheduleChannel !== "notification" ? (
              <Input
                value={schedulePhone}
                onChange={(event) => setSchedulePhone(event.target.value)}
                dir="ltr"
                inputMode="tel"
                placeholder={t("payrollArch.schedulePhonePlaceholder")}
                aria-label={t("payrollArch.schedulePhonePlaceholder")}
                className="mt-2 h-9 rounded-xl border-line bg-sunken font-bold tabular-nums"
              />
            ) : null}
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleSchedule()}
              disabled={columns.length === 0 || scheduling}
              className="mt-2 h-9 w-full rounded-xl px-3 text-[11px] font-black"
            >
              <Clock3 size={13} className="me-1.5" aria-hidden />
              {t("payrollArch.scheduleCreate")}
            </Button>
          </div>
        </div>

        <DialogFooter className="gap-2 border-t border-line bg-sunken/50 p-4 sm:px-6">
          <Button variant="outline" onClick={() => onOpenChange(false)} className="h-11 flex-1 rounded-xl font-black">
            {t("payrollArch.close")}
          </Button>
          <Button
            onClick={handleDownload}
            disabled={columns.length === 0}
            className="h-11 flex-1 rounded-xl bg-accent font-black text-white hover:bg-accent-strong"
          >
            <Download size={14} className="me-1.5" aria-hidden />
            {t("payrollArch.exportDownload")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default PayrollExportBuilder;

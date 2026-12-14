import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import {
  Activity,
  AlertTriangle,
  CalendarRange,
  CheckCircle2,
  Clock,
  Copy,
  Moon,
  RotateCcw,
  Sparkles,
  Sun,
  Timer,
  Trash2,
  Wand2,
} from "lucide-react";
import { toast } from "react-hot-toast";
import { motion } from "framer-motion";
import { businessSettingsService } from "@/services/businessSettingsService";
import {
  useBusinessSettingsQuery,
  useInvalidateBusinessSettings,
} from "@/features/business-settings/hooks/useBusinessSettingsQuery";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { PremiumCard, SkeletonCard } from "@/components/shared/PremiumUI";
import { SaveBar, SettingsSection } from "@/features/settings";
import { StatCard } from "@/components/shared/DisplayComponents";
import ConfirmDialog from "@/components/shared/ConfirmDialog";
import ConflictBanner from "@/components/shared/ConflictBanner";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/core/utils";
import { useTranslation } from "react-i18next";
import { useForm, useWatch } from "react-hook-form";
import {
  errorHeadline,
  isConflict,
  toErrorLines,
  type ApiErrorLine,
} from "@/lib/core/apiErrors";
import {
  PRESETS,
  WORKING_HOURS_DAYS,
  buildTimeline,
  buildWorkingHours,
  cloneWorkingHours,
  crossesMidnight,
  dayKeyFor,
  emptyDay,
  findTimelineGaps,
  formatRange,
  makeDay,
  normalizeWorkingHours,
  sameWorkingHours,
  summarizeWorkingHours,
  timelineCoverage,
  validateDay,
  weekBarPercent,
  windowMinutes,
  type DayKey,
  type WorkingHoursMap,
} from "@/lib/domain/workingHours";

type WorkingHoursPanelProps = {
  onDirtyChange?: (dirty: boolean) => void;
  onVersionChange?: (version: number | undefined) => void;
};

type PendingAction =
  | { kind: "copy-all"; source: DayKey }
  | { kind: "preset"; presetId: string }
  | { kind: "discard" };

const HOURS_DRAFT_STORAGE_KEY = "salonpro:hours-draft:v1";

const WorkingHoursPanel = ({ onDirtyChange, onVersionChange }: WorkingHoursPanelProps) => {
  const { t, i18n } = useTranslation("owner");

  const dayName = (d: DayKey): string => t(`workingHours.day.${d}`);
  const dayShort = (d: DayKey): string => t(`workingHours.dayShort.${d}`);
  const fmtDur = (minutes: number): string => {
    if (minutes <= 0) return "—";
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    if (m === 0) return t("workingHours.durHour", { h });
    if (h === 0) return t("workingHours.durMin", { m });
    return t("workingHours.durHM", { h, m });
  };
  const errLabel = (raw: string | null): string => {
    if (!raw) return "";
    if (raw === "حدد وقت الفتح والإغلاق") return t("workingHours.errMissing");
    if (raw === "صيغة الوقت غير صحيحة") return t("workingHours.errFormat");
    if (raw === "وقت الإغلاق لا يمكن أن يساوي وقت الفتح") return t("workingHours.errSame");
    if (raw.startsWith("مدة الدوام قصيرة جداً")) return t("workingHours.errShort");
    return raw;
  };
  const presetLabel = (id: string): string => t(`workingHours.preset.${id}_label`);
  const presetDesc = (id: string): string => t(`workingHours.preset.${id}_desc`);

  const emptyHours = useMemo(() => normalizeWorkingHours(), []);
  // RHF owns the editable schedule (same ownership pattern as the shop and
  // loyalty tabs). The per-day validation below is unchanged on purpose:
  // validateDay returns canonical Arabic reasons that errLabel maps to
  // translations by exact match, so wrapping it in a resolver would risk
  // changing user-visible messages.
  const form = useForm<WorkingHoursMap>({
    defaultValues: cloneWorkingHours(emptyHours),
  });
  const watchedHours = useWatch({ control: form.control });
  const hours = useMemo(
    () =>
      ({ ...cloneWorkingHours(emptyHours), ...(watchedHours ?? {}) }) as WorkingHoursMap,
    [watchedHours, emptyHours],
  );
  const setHours = useCallback<Dispatch<SetStateAction<WorkingHoursMap>>>(
    (action) => {
      const current = form.getValues();
      const next =
        typeof action === "function"
          ? (action as (prev: WorkingHoursMap) => WorkingHoursMap)(current)
          : action;
      form.reset(next);
    },
    [form],
  );
  const [initialHours, setInitialHours] = useState<WorkingHoursMap>(() =>
    cloneWorkingHours(emptyHours),
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [applySource, setApplySource] = useState<DayKey>("saturday");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [saveErrors, setSaveErrors] = useState<ApiErrorLine[]>([]);
  const [conflict, setConflict] = useState<string | null>(null);
  const [conflictServerHours, setConflictServerHours] = useState<WorkingHoursMap | null>(null);
  const [conflictServerVersion, setConflictServerVersion] = useState<number | undefined>(undefined);
  const [conflictDismissed, setConflictDismissed] = useState(false);
  const [conflictMeta, setConflictMeta] = useState<string | null>(null);
  const [useServerOpen, setUseServerOpen] = useState(false);
  const [settingsVersion, setSettingsVersion] = useState<number | undefined>(undefined);
  const [draftAvailable, setDraftAvailable] = useState<WorkingHoursMap | null>(null);
  const [holidayDate, setHolidayDate] = useState("");
  const [holidayLabel, setHolidayLabel] = useState("");
  const [holidayOpen, setHolidayOpen] = useState(false);
  const [holidayOpenTime, setHolidayOpenTime] = useState("10:00");
  const [holidayCloseTime, setHolidayCloseTime] = useState("22:00");

  const handleVersion = useCallback((version: number | undefined) => {
    setSettingsVersion(version);
    onVersionChange?.(version);
  }, [onVersionChange]);

  const formatConflictMeta = (editor: { name?: string | null; at?: string | null } | null | undefined): string | null => {
    if (!editor) return null;
    const isArabic = (i18n.resolvedLanguage || i18n.language || "ar").startsWith("ar");
    const when = editor.at
      ? new Date(editor.at).toLocaleString(isArabic ? "ar-EG" : "en-GB", {
          dateStyle: "medium",
          timeStyle: "short",
        })
      : "—";
    return t("settings.conflictEditedBy", { name: editor.name || "—", when });
  };

  const todayKey = useMemo(() => dayKeyFor(), []);

  // Shared React Query cache: the shell and sibling panels read the same
  // business-settings row through this key, so tab-hopping does not refetch.
  // The local draft state below still owns editing/conflict handling; the
  // query only supplies the initial snapshot (applied once per load).
  const settingsQuery = useBusinessSettingsQuery();
  const invalidateSettings = useInvalidateBusinessSettings();
  const loadedOnceRef = useRef(false);

  useEffect(() => {
    if (!settingsQuery.data || loadedOnceRef.current) return;
    loadedOnceRef.current = true;
    const settings = settingsQuery.data as Record<string, unknown>;
    const normalized = normalizeWorkingHours(
      ((settings?.working_hours || settings?.workingHours || {}) as Record<string, unknown>),
    );
    setHours(normalized);
    setInitialHours(cloneWorkingHours(normalized));
    handleVersion(Number(settings?.version ?? 0) || undefined);
    setLoading(false);
    // Draft recovery offer (never auto-applied over server state).
    try {
      const rawDraft = window.localStorage.getItem(HOURS_DRAFT_STORAGE_KEY);
      if (rawDraft) {
        const parsed = JSON.parse(rawDraft) as { hours?: unknown };
        const draftHours = normalizeWorkingHours(parsed.hours);
        if (!sameWorkingHours(draftHours, normalized)) {
          setDraftAvailable(draftHours);
        } else {
          window.localStorage.removeItem(HOURS_DRAFT_STORAGE_KEY);
        }
      }
    } catch {
      /* corrupt draft ignored; autosave will overwrite */
    }
  }, [settingsQuery.data, handleVersion]);

  useEffect(() => {
    if (settingsQuery.isError && !loadedOnceRef.current) {
      setLoadError(t("workingHours.loadError"));
      toast.error(t("workingHours.loadToast"));
      setLoading(false);
    }
  }, [settingsQuery.isError, t]);

  const fetchHours = useCallback(async () => {
    loadedOnceRef.current = false;
    setLoading(true);
    setLoadError(null);
    setSaveErrors([]);
    setConflict(null);
    await settingsQuery.refetch();
  }, [settingsQuery]);

  const isDirty = useMemo(() => !sameWorkingHours(hours, initialHours), [hours, initialHours]);

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  useEffect(() => {
    if (!isDirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [isDirty]);

  // Autosave dirty hours locally (debounced); clear when clean again,
  // unless a restore offer is pending (that decision owns the draft).
  useEffect(() => {
    if (loading) return;
    if (!isDirty) {
      if (!draftAvailable) {
        try {
          window.localStorage.removeItem(HOURS_DRAFT_STORAGE_KEY);
        } catch {
          /* storage unavailable */
        }
      }
      return;
    }
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(
          HOURS_DRAFT_STORAGE_KEY,
          JSON.stringify({ hours, savedAt: Date.now() }),
        );
      } catch {
        /* best-effort draft */
      }
    }, 800);
    return () => window.clearTimeout(timer);
  }, [isDirty, hours, loading, draftAvailable]);

  const stats = useMemo(() => summarizeWorkingHours(hours), [hours]);
  const todayStatus = useMemo(() => {
    const cfg = hours[todayKey];
    if (!cfg?.is_open) return { title: t("workingHours.closed"), hint: t("workingHours.todayClosedHint"), open: false, range: null as string | null };
    const range = formatRange(cfg);
    const duration = fmtDur(windowMinutes(cfg));
    return { title: range ?? t("workingHours.open"), range, hint: `${duration}${crossesMidnight(cfg) ? ` • ${t("workingHours.endsNextDay")}` : ""}`, open: true };
  }, [hours, todayKey, t]);

  const errors = useMemo(() => {
    const map = {} as Record<DayKey, string | null>;
    WORKING_HOURS_DAYS.forEach((day) => {
      map[day] = validateDay(hours[day] || emptyDay());
    });
    return map;
  }, [hours]);

  const hasErrors = useMemo(() => WORKING_HOURS_DAYS.some((d) => Boolean(errors[d])), [errors]);

  const handleToggle = (day: DayKey) => {
    setHours((prev) => {
      const cur = prev[day] || emptyDay();
      return { ...prev, [day]: makeDay(!cur.is_open, cur.open_time, cur.close_time) };
    });
  };

  const handleChange = (day: DayKey, field: "open_time" | "close_time", value: string) => {
    setHours((prev) => ({
      ...prev,
      [day]: { ...(prev[day] || emptyDay()), [field]: value || null },
    }));
  };

  const handleResetDay = (day: DayKey) => {
    setHours((prev) => ({ ...prev, [day]: { ...initialHours[day] } }));
    toast.success(t("workingHours.dayReset", { day: dayName(day) }));
  };

  const applyCopyToAll = (source: DayKey) => {
    const src = hours[source];
    if (!src) return;
    setHours(buildWorkingHours(() => ({ ...src })));
    toast.success(
      src.is_open
        ? t("workingHours.copyFrom", { day: dayName(source), range: formatRange(src) ?? "" })
        : t("workingHours.copyFromClosed", { day: dayName(source) }),
    );
  };

  const applyPreset = (presetId: string) => {
    const preset = PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    // Templates replace the weekly pattern only; per-date holidays survive.
    setHours((prev) => ({ ...preset.build(), holidays: prev.holidays ?? {} }));
    toast.success(t("workingHours.presetApplied"));
  };

  const addHoliday = () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(holidayDate)) {
      toast.error(t("workingHours.holidayInvalidDate"));
      return;
    }
    const cfg = makeDay(holidayOpen, holidayOpenTime, holidayCloseTime);
    const err = validateDay(cfg);
    if (err) {
      toast.error(errLabel(err));
      return;
    }
    const label = holidayLabel.trim();
    setHours((prev) => ({
      ...prev,
      holidays: {
        ...(prev.holidays ?? {}),
        [holidayDate]: label ? { ...cfg, label } : cfg,
      },
    }));
    setHolidayDate("");
    setHolidayLabel("");
  };

  const removeHoliday = (date: string) => {
    setHours((prev) => {
      const next = { ...(prev.holidays ?? {}) };
      delete next[date];
      return { ...prev, holidays: next };
    });
  };

  const handleResetAll = () => {
    setHours(cloneWorkingHours(initialHours));
    toast.success(t("workingHours.resetAll"));
  };

  const handleSave = async () => {
    if (hasErrors) {
      const firstErrDay = WORKING_HOURS_DAYS.find((d) => errors[d]);
      if (firstErrDay) toast.error(`${dayName(firstErrDay)}: ${errLabel(errors[firstErrDay])}`);
      return;
    }
    setSaving(true);
    setSaveErrors([]);
    setConflict(null);
    try {
      const payload: Record<string, unknown> = { working_hours: hours };
      if (settingsVersion) payload.expectedVersion = settingsVersion;
      const saved = await businessSettingsService.updateWorkingHours(payload);
      const raw = (saved ?? {}) as Record<string, unknown>;
      const persisted = saved
        ? normalizeWorkingHours(
            ((raw.working_hours ?? raw.workingHours ?? {}) as Record<string, unknown>),
          )
        : hours;
      setHours(persisted);
      setInitialHours(cloneWorkingHours(persisted));
      setConflictMeta(null);
      const nextVersion = Number(raw.version ?? 0) || undefined;
      if (nextVersion) handleVersion(nextVersion);
      invalidateSettings();
      try {
        window.localStorage.removeItem(HOURS_DRAFT_STORAGE_KEY);
      } catch {
        /* storage unavailable */
      }
      setDraftAvailable(null);
      toast.success(t("workingHours.saved"));
    } catch (err: unknown) {
      if (isConflict(err)) {
        const data = (err as { response?: { data?: { last_editor?: { name?: string | null; at?: string | null } | null } } })?.response?.data;
        const [line] = toErrorLines(err, t("workingHours.conflictFallback"));
        setConflict(line?.message ?? t("workingHours.conflictFallback"));
        setConflictMeta(formatConflictMeta(data?.last_editor));
        toast.error(t("workingHours.conflictToast"));
        return;
      }
      const lines = toErrorLines(err, t("workingHours.saveFailedFallback"));
      setSaveErrors(lines);
      toast.error(errorHeadline(lines, t("workingHours.saveFailedFallback")));
    } finally {
      setSaving(false);
    }
  };

  const handleConflictFetchLatest = useCallback(async () => {
    try {
      const settings = await businessSettingsService.get();
      const normalized = normalizeWorkingHours(
        ((settings as Record<string, unknown> | undefined)?.working_hours ||
          (settings as Record<string, unknown> | undefined)?.workingHours ||
          {}) as Record<string, unknown>,
      );
      // Inspection only: keep the stale expectedVersion so a plain save re-conflicts.
      setConflictServerHours(normalized);
      setConflictServerVersion(Number((settings as Record<string, unknown> | undefined)?.version ?? 0) || undefined);
    } catch {
      toast.error(t("workingHours.loadToast"));
    }
  }, [t]);

  const conflictDiff = useMemo(() => {
    if (!conflictServerHours) return [];
    return WORKING_HOURS_DAYS.filter(
      (day) =>
        JSON.stringify(initialHours[day] ?? null) !==
        JSON.stringify(conflictServerHours[day] ?? null),
    ).map((day) => ({
      rowId: day,
      label: dayName(day),
      mine: formatRange(hours[day] ?? emptyDay()) ?? t("workingHours.closed"),
      server: formatRange(conflictServerHours[day] ?? emptyDay()) ?? t("workingHours.closed"),
      note:
        JSON.stringify(hours[day] ?? null) !== JSON.stringify(initialHours[day] ?? null)
          ? t("settings.conflictBoth")
          : t("settings.conflictServerOnly"),
    }));
  }, [conflictServerHours, hours, initialHours, emptyDay, t]);

  const keepConflictDraft = () => {
    setConflictDismissed(true);
    setConflictMeta(null);
    setConflict(null);
    setConflictServerHours(null);
    setConflictServerVersion(undefined);
  };

  const applyServerHours = () => {
    setUseServerOpen(false);
    if (!conflictServerHours) return;
    const next = cloneWorkingHours(conflictServerHours);
    setHours(next);
    setInitialHours(cloneWorkingHours(next));
    if (conflictServerVersion) handleVersion(conflictServerVersion);
    setConflictDismissed(false);
    setConflictMeta(null);
    setConflict(null);
    setConflictServerHours(null);
    setConflictServerVersion(undefined);
  };

  const applyServerDay = (day: DayKey) => {
    if (!conflictServerHours?.[day]) return;
    const incoming = { ...(conflictServerHours[day] as object) };
    setHours((prev) => ({ ...prev, [day]: incoming as WorkingHoursMap[DayKey] }));
    setConflictServerHours((prev) =>
      prev ? { ...prev, [day]: { ...(hours[day] ?? emptyDay()) } } : prev,
    );
  };

  const keepMineDay = (day: DayKey) => {
    setConflictServerHours((prev) =>
      prev ? { ...prev, [day]: { ...(hours[day] ?? emptyDay()) } } : prev,
    );
  };

  const runPending = () => {
    if (!pending) return;
    if (pending.kind === "copy-all") applyCopyToAll(pending.source);
    else if (pending.kind === "preset") applyPreset(pending.presetId);
    else handleResetAll();
    setPending(null);
  };

  const confirmCopyAll = (source: DayKey) => {
    if (sameWorkingHours(hours, buildWorkingHours(() => ({ ...hours[source] })))) return;
    setPending({ kind: "copy-all", source });
  };

  const confirmPreset = (presetId: string) => {
    const preset = PRESETS.find((p) => p.id === presetId);
    if (preset && sameWorkingHours(hours, preset.build())) {
      toast(t("workingHours.presetSameToast"), { icon: "ℹ️" });
      return;
    }
    setPending({ kind: "preset", presetId });
  };

  const confirmDiscardAll = () => {
    if (!isDirty) return;
    setPending({ kind: "discard" });
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <SkeletonCard variant="stats" />
          <SkeletonCard variant="stats" />
          <SkeletonCard variant="stats" />
          <SkeletonCard variant="stats" />
        </div>
        <SkeletonCard variant="content" height={320} />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="space-y-6">
        <div className="rounded-2xl border border-dashed border-line bg-raised p-8 flex flex-col items-center gap-4 text-center">
          <p className="text-sm font-black text-content">{t("workingHours.loadTitle")}</p>
          <p className="text-xs font-bold text-content-secondary max-w-md">{loadError}</p>
          <Button onClick={fetchHours} className="h-11 rounded-xl px-6 text-xs font-black">
            <RotateCcw size={14} className="ms-2" /> {t("workingHours.retry")}
          </Button>
        </div>
      </div>
    );
  }

  const overnightCount = stats.overnightDays.length;

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-2 duration-300">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label={t("workingHours.openDays")}
          value={`${stats.openDays} / 7`}
          icon={Sun}
          variant="success"
          hint={t("workingHours.perWeek", { hours: stats.totalHours })}
        />
        <StatCard
          label={t("workingHours.closedDays")}
          value={`${stats.closedDays}`}
          icon={Moon}
          variant="secondary"
          hint={stats.closedDays === 0 ? t("workingHours.allWeek") : t("workingHours.restDays")}
        />
        <StatCard
          label={t("workingHours.totalHours")}
          value={`${stats.totalHours} ${t("workingHours.hoursUnit")}`}
          icon={Timer}
          variant="primary"
          hint={stats.totalHours >= 60 ? t("workingHours.intensiveWeek") : stats.totalHours >= 40 ? t("workingHours.balancedWeek") : t("workingHours.lightWeek")}
        />
        <StatCard
          label={`${t("workingHours.todayLabel")} • ${dayName(todayKey)}`}
          value={todayStatus.range ? <span dir="ltr">{todayStatus.range}</span> : todayStatus.title}
          icon={CalendarRange}
          variant={todayStatus.open ? "success" : "warning"}
          hint={todayStatus.hint}
        />
      </div>

      {draftAvailable && (
        <div
          role="status"
          className="flex flex-col gap-3 rounded-2xl border border-warning-line bg-warning-bg px-4 py-3 sm:flex-row sm:items-center"
        >
          <p className="flex-1 text-xs font-black text-warning">{t("workingHours.draftFound")}</p>
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setHours(draftAvailable);
                setDraftAvailable(null);
              }}
              className="h-9 rounded-xl px-4 text-xs font-black"
            >
              {t("workingHours.draftRestore")}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                try {
                  window.localStorage.removeItem(HOURS_DRAFT_STORAGE_KEY);
                } catch {
                  /* storage unavailable */
                }
                setDraftAvailable(null);
              }}
              className="h-9 rounded-xl px-4 text-xs font-black"
            >
              {t("workingHours.draftDiscard")}
            </Button>
          </div>
        </div>
      )}

      {overnightCount > 0 && (
        <div className="flex items-start gap-3 rounded-2xl border border-accent/20 bg-accent/10 px-4 py-3 text-[11px] font-black text-accent">
          <Moon size={16} className="mt-0.5 shrink-0" />
          <span>
            {overnightCount === 1 ? t("workingHours.oneDay") : t("workingHours.daysOvernight", { count: overnightCount })} {t("workingHours.overnightNote", { days: stats.overnightDays.map((d) => dayName(d)).join((i18n.resolvedLanguage || i18n.language || "ar").startsWith("en") ? ", " : "\u060C ") })}
          </span>
        </div>
      )}

      <SettingsSection
        id="working-hours-section"
        icon={Clock}
        title={t("workingHours.panelTitle")}
        subtitle={t("workingHours.panelSubtitle")}
        actions={
          <div className="flex items-center gap-2">
            {isDirty && (
              <Badge variant="warning" className="rounded-full px-3 py-1 text-[11px] font-black">
                {t("workingHours.unsavedBadge")}
              </Badge>
            )}
            {hasErrors && (
              <Badge variant="danger" className="rounded-full px-3 py-1 text-[11px] font-black">
                {t("workingHours.reviewErrors")}
              </Badge>
            )}
          </div>
        }
      >
        {conflict && (
          <ConflictBanner
            message={conflict}
            meta={conflictMeta ?? undefined}
            mineLabel={t("settings.conflictColumnMine")}
            serverLabel={t("settings.conflictColumnServer")}
            fieldLabel={t("settings.conflictFieldColumn")}
            caption={t("settings.conflictDiffCaption")}
            diff={conflictDiff}
            renderRowActions={(row) => (
              <div className="flex flex-wrap gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => row.rowId && keepMineDay(row.rowId as DayKey)}
                  className="h-7 px-2 text-label-sm"
                >
                  {t("settings.conflictKeepMine")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => row.rowId && applyServerDay(row.rowId as DayKey)}
                  className="h-7 px-2 text-label-sm"
                >
                  {t("settings.conflictUseServer")}
                </Button>
              </div>
            )}
            actions={[
              {
                id: "show-server",
                label: t("settings.conflictShowServer"),
                icon: Activity,
                onClick: () => void handleConflictFetchLatest(),
              },
              {
                id: "keep",
                label: t("settings.conflictKeepMine"),
                onClick: keepConflictDraft,
              },
              ...(conflictServerHours
                ? [
                    {
                      id: "use-server",
                      label: t("settings.conflictUseServer"),
                      onClick: () => setUseServerOpen(true),
                      tone: "danger" as const,
                    },
                  ]
                : []),
            ]}
          />
        )}

        {conflictDismissed && (
          <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-warning-line bg-warning-bg px-4 py-3">
            <Badge variant="warning" className="rounded-full px-3 py-1 text-label-sm font-semibold">
              {t("settings.conflictUnresolved")}
            </Badge>
            <Button
              type="button"
              variant="ghost"
              className="h-auto p-0 text-label-sm font-semibold text-accent underline"
              onClick={() => {
                setConflictDismissed(false);
                setConflict(t("workingHours.conflictFallback"));
              }}
            >
              {t("settings.conflictReview")}
            </Button>
          </div>
        )}

        {saveErrors.length > 0 && (
          <div role="alert" className="mb-4 rounded-xl border border-danger-line bg-danger-bg px-4 py-3">
            <div className="flex items-center gap-2 text-label-sm font-semibold text-danger-content">
              <AlertTriangle size={16} className="shrink-0" />
              {saveErrors.length === 1
                ? t("workingHours.saveFailedOne")
                : t("workingHours.saveFailedMany", { count: saveErrors.length })}
            </div>
            <ul className="mt-2 space-y-1 pe-4">
              {saveErrors.map((line, index) => (
                <li key={`${line.field ?? "err"}-${index}`} className="text-label-sm text-danger-content">
                  {line.field ? <span className="font-semibold">{line.field}: </span> : null}
                  {line.message}
                </li>
              ))}
            </ul>
          </div>
        )}

        {hasErrors && (
          <div
            role="alert"
            className="mb-4 flex items-center gap-2 rounded-xl border border-danger-line bg-danger px-4 py-3 text-[11px] font-black text-danger"
          >
            <AlertTriangle size={16} className="shrink-0" />
            {t("workingHours.dayErrorBanner")}
          </div>
        )}

        <PremiumCard
          noPadding
          hoverable={false}
          animate={false}
          className="overflow-hidden border-line/60 mb-6"
        >
          <div className="p-4 sm:p-5">
            <div className="flex items-center justify-between mb-3 gap-3 flex-wrap">
              <h4 className="text-[11px] font-black text-content-secondary flex items-center gap-2">
                <Sparkles size={14} className="text-accent" /> {t("workingHours.weekPreview")}
              </h4>
              <span className="text-[11px] font-bold text-content-secondary hidden sm:inline">
                {t("workingHours.weekPreviewHint")}
              </span>
            </div>
            <div className="grid grid-cols-7 gap-2">
              {WORKING_HOURS_DAYS.map((day) => {
                const cfg = hours[day];
                const isToday = day === todayKey;
                const overnight = crossesMidnight(cfg);
                const pct = weekBarPercent(cfg);
                const err = errors[day];
                const range = formatRange(cfg);
                return (
                  <div
                    key={day}
                    className={cn(
                      "relative flex flex-col items-center gap-2 rounded-2xl border p-2 sm:p-3 transition-all",
                      isToday ? "border-accent/30 bg-accent/5 shadow-sm" : "border-line bg-raised",
                      !cfg.is_open && "bg-sunken/40",
                      err && "border-danger-line bg-danger/60",
                    )}
                  >
                    {isToday && (
                      <span className="absolute -top-2 left-1/2 -translate-x-1/2 rounded-full bg-accent px-2 py-0.5 text-[11px] font-bold text-white shadow">
                        {t("workingHours.todayLabel")}
                      </span>
                    )}
                    <div className="text-[11px] font-black text-content mt-1">{dayName(day)}</div>
                    <div className="w-full flex-1 flex items-end justify-center" style={{ minHeight: 56 }}>
                      <div
                        className={cn(
                          "relative w-full rounded-xl flex items-center justify-center text-[11px] font-black transition-all",
                          cfg.is_open
                            ? overnight
                              ? "bg-warning text-white shadow-sm"
                              : "bg-accent text-white shadow-sm"
                            : "bg-border text-content-secondary border border-dashed",
                          err && cfg.is_open && "bg-danger",
                        )}
                        style={{ height: `${pct}%`, minHeight: cfg.is_open ? 28 : 22 }}
                        title={cfg.is_open ? range ?? "" : t("workingHours.closed")}
                      >
                        {cfg.is_open ? (
                          <span className="hidden sm:inline tabular-nums" dir="ltr">
                            {overnight ? `${cfg.open_time}–${cfg.close_time} +1` : `${cfg.open_time}–${cfg.close_time}`}
                          </span>
                        ) : (
                          t("workingHours.closed")
                        )}
                        {overnight && (
                          <Moon
                            size={13}
                            className="absolute -top-1 -left-1 rounded-full bg-white/25 p-0.5"
                          />
                        )}
                      </div>
                    </div>
                    <div className="text-[11px] font-bold tabular-nums text-content-secondary h-3">
                      {cfg.is_open ? fmtDur(windowMinutes(cfg)) || "—" : "—"}
                    </div>
                    {err && (
                      <div className="text-[8px] font-black text-danger text-center leading-tight">
                        {errLabel(err)}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </PremiumCard>

        <WeekTimeline hours={hours} />

        <PremiumCard noPadding hoverable={false} animate={false} className="overflow-hidden border-line/60 mb-6">
          <div className="p-4 sm:p-5 space-y-4">
            <div>
              <h4 className="text-[11px] font-black text-content-secondary flex items-center gap-2">
                <CalendarRange size={14} className="text-accent" /> {t("workingHours.holidaysTitle")}
              </h4>
              <p className="mt-1 text-[11px] font-medium text-content-secondary">{t("workingHours.holidaysDesc")}</p>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_auto_auto]">
              <div className="space-y-1.5">
                <label htmlFor="holiday-date" className="text-[11px] font-black tracking-widest text-content-secondary uppercase">
                  {t("workingHours.holidayDate")}
                </label>
                <Input
                  id="holiday-date"
                  type="date"
                  value={holidayDate}
                  onChange={(e) => setHolidayDate(e.target.value)}
                  className="h-11 rounded-xl bg-sunken border-line font-bold"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="holiday-label" className="text-[11px] font-black tracking-widest text-content-secondary uppercase">
                  {t("workingHours.holidayLabel")}
                </label>
                <Input
                  id="holiday-label"
                  value={holidayLabel}
                  onChange={(e) => setHolidayLabel(e.target.value)}
                  placeholder={t("workingHours.holidayLabelPlaceholder")}
                  maxLength={60}
                  className="h-11 rounded-xl bg-sunken border-line font-bold"
                />
              </div>
              <div className="space-y-1.5">
                <span className="block text-[11px] font-black tracking-widest text-content-secondary uppercase">
                  {holidayOpen ? t("workingHours.holidayCustomHours") : t("workingHours.holidayClosed")}
                </span>
                <Switch checked={holidayOpen} onCheckedChange={setHolidayOpen} aria-label={t("workingHours.holidayCustomHours")} />
              </div>
              <div className="flex items-end">
                <Button type="button" onClick={addHoliday} className="h-11 rounded-xl px-5 text-xs font-black">
                  {t("workingHours.holidayAdd")}
                </Button>
              </div>
            </div>
            {holidayOpen && (
              <div className="grid grid-cols-2 gap-3 max-w-md">
                <div className="space-y-1.5">
                  <label htmlFor="holiday-open" className="text-[11px] font-black tracking-widest text-content-secondary uppercase">
                    {t("workingHours.openLabel")}
                  </label>
                  <Input id="holiday-open" type="time" value={holidayOpenTime} onChange={(e) => setHolidayOpenTime(e.target.value)} className="h-11 rounded-xl bg-sunken border-line font-bold" dir="ltr" />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="holiday-close" className="text-[11px] font-black tracking-widest text-content-secondary uppercase">
                    {t("workingHours.closeLabel")}
                  </label>
                  <Input id="holiday-close" type="time" value={holidayCloseTime} onChange={(e) => setHolidayCloseTime(e.target.value)} className="h-11 rounded-xl bg-sunken border-line font-bold" dir="ltr" />
                </div>
              </div>
            )}
            {Object.keys(hours.holidays ?? {}).length === 0 ? (
              <p className="text-[11px] font-bold text-content-secondary">{t("workingHours.holidayEmpty")}</p>
            ) : (
              <ul className="space-y-2">
                {Object.entries(hours.holidays ?? {})
                  .sort(([a], [b]) => a.localeCompare(b))
                  .map(([date, cfg]) => (
                    <li key={date} className="flex items-center justify-between gap-3 rounded-xl border border-line bg-sunken/50 px-3 py-2">
                      <span className="min-w-0 text-xs font-bold text-content">
                        <span dir="ltr">{date}</span>
                        {cfg.label ? <span className="text-content-secondary"> — {cfg.label}</span> : null}
                        <span className="text-content-secondary">
                          {" • "}
                          {cfg.is_open ? (
                            <span dir="ltr">{formatRange(cfg)}</span>
                          ) : (
                            t("workingHours.closed")
                          )}
                        </span>
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => removeHoliday(date)}
                        className="shrink-0 text-danger hover:text-danger"
                        aria-label={`${t("workingHours.holidayDelete")} ${date}`}
                      >
                        <Trash2 size={14} />
                      </Button>
                    </li>
                  ))}
              </ul>
            )}
          </div>
        </PremiumCard>

        <PremiumCard
          noPadding
          hoverable={false}
          animate={false}
          className="overflow-hidden border-line/60 mb-6"
        >
          <div className="p-4 flex flex-col gap-4">
            <div className="flex flex-col gap-3">
              <span className="text-[11px] font-black text-content-secondary flex items-center gap-1.5">
                <Wand2 size={12} className="text-accent" /> {t("workingHours.quickTemplates")}
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2">
                {PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => confirmPreset(preset.id)}
                    className="group flex flex-col items-start gap-0.5 rounded-xl border border-line bg-raised px-3 py-2.5 text-right transition-all hover:border-accent/40 hover:bg-accent-soft/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                  >
                    <span className="text-[11px] font-black text-content group-hover:text-accent transition-colors">
                      {presetLabel(preset.id)}
                    </span>
                    <span className="text-[11px] font-bold text-content-secondary leading-snug">
                      {presetDesc(preset.id)}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-t border-line/60 pt-4">
              <div className="flex items-center gap-2 w-full lg:w-auto">
                <div className="flex items-center gap-2 flex-1 lg:flex-none bg-sunken rounded-xl border border-line p-1">
                  <label
                    htmlFor="working-hours-copy-source"
                    className="text-[11px] font-black text-content-secondary px-2 whitespace-nowrap"
                  >
                    {t("workingHours.copyFromLabel")}
                  </label>
                  <Select value={applySource} onValueChange={(v) => setApplySource(v as DayKey)}>
                    <SelectTrigger
                      id="working-hours-copy-source"
                      className="h-8 flex-1 min-w-[160px] rounded-lg bg-raised border-line text-[11px] font-black"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {WORKING_HOURS_DAYS.map((d) => (
                        <SelectItem key={d} value={d}>
                          {dayName(d)} {hours[d]?.is_open ? `(${hours[d].open_time}-${hours[d].close_time})` : `(${t("workingHours.closed")})`}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => confirmCopyAll(applySource)}
                    className="h-8 rounded-lg text-[11px] font-black gap-1 shrink-0"
                  >
                    <Copy size={13} /> {t("workingHours.applyAll")}
                  </Button>
                </div>
              </div>
              <p className="text-[11px] font-bold text-content-secondary leading-relaxed lg:text-left">
                {t("workingHours.templatesNote")}
              </p>
            </div>
          </div>
        </PremiumCard>

        <PremiumCard noPadding hoverable={false} animate={false} className="overflow-hidden p-0 mb-6">
          <div className="divide-y divide-border">
            {WORKING_HOURS_DAYS.map((day) => {
              const cfg = hours[day] || emptyDay();
              const err = errors[day];
              const isToday = day === todayKey;
              const dur = cfg.is_open ? fmtDur(windowMinutes(cfg)) : null;
              const overnight = crossesMidnight(cfg);
              const range = formatRange(cfg);
              return (
                <div
                  key={day}
                  className={cn(
                    "p-4 sm:p-5 flex flex-col gap-4 transition-colors",
                    cfg.is_open ? "bg-raised" : "bg-sunken/20",
                    isToday && "ring-1 ring-accent/15 ring-inset",
                    err && "bg-danger/40",
                  )}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-4 min-w-0 flex-1">
                      <div
                        className={cn(
                          "h-12 w-12 rounded-2xl flex items-center justify-center font-black text-sm shrink-0 border shadow-sm transition-colors",
                          cfg.is_open
                            ? "bg-accent text-white border-accent"
                            : "bg-sunken text-content-secondary border-line",
                          isToday && cfg.is_open && "ring-2 ring-accent/20",
                        )}
                      >
                        {dayName(day).charAt(0)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-black text-content">{dayName(day)}</span>
                          {isToday && (
                            <Badge variant="primary" className="h-5 text-[11px] px-2">
                              {t("workingHours.todayLabel")}
                            </Badge>
                          )}
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 h-5 rounded-full border px-2 text-[11px] font-black",
                              cfg.is_open
                                ? "bg-success text-success border-success-line"
                                : "bg-sunken text-content-secondary border-line",
                            )}
                          >
                            <span
                              className={cn(
                                "h-1.5 w-1.5 rounded-full",
                                cfg.is_open ? "bg-success" : "bg-muted",
                              )}
                            />
                            {cfg.is_open ? t("workingHours.open") : t("workingHours.closed")}
                          </span>
                          {dur && (
                            <span className="inline-flex h-5 items-center rounded-full bg-accent/10 border border-accent/15 px-2 text-[11px] font-black text-accent tabular-nums">
                              {dur}
                            </span>
                          )}
                          {overnight && (
                            <span className="inline-flex items-center gap-1 h-5 rounded-full bg-warning-bg text-warning border border-warning-line px-2 text-[11px] font-black">
                              <Moon size={13} /> {t("workingHours.afterMidnight")}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-bold text-content-secondary mt-1 tabular-nums">
                          {cfg.is_open ? (
                            <>
                              <span dir="ltr">{range}</span> — {dur}
                            </>
                          ) : (
                            t("workingHours.weeklyOff")
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                      {cfg.is_open ? (
                        <motion.div
                          initial={{ opacity: 0, scale: 0.98 }}
                          animate={{ opacity: 1, scale: 1 }}
                          className="flex items-center gap-2 sm:gap-3 bg-sunken/50 rounded-2xl border border-line p-2 sm:p-3"
                        >
                          <div className="flex-1 sm:flex-none space-y-1">
                            <label
                              htmlFor={`open-${day}`}
                              className="text-[11px] font-black text-content-secondary me-1 block"
                            >
                              {t("workingHours.openLabel")}
                            </label>
                            <Input
                              id={`open-${day}`}
                              type="time"
                              step={300}
                              value={cfg.open_time ?? ""}
                              onChange={(e) => handleChange(day, "open_time", e.target.value)}
                              aria-invalid={Boolean(err)}
                              aria-describedby={err ? `err-${day}` : undefined}
                              className={cn(
                                "h-10 rounded-xl bg-raised border-line font-black text-xs w-full sm:w-32 tabular-nums",
                                err && "border-danger-line focus-visible:ring-danger",
                              )}
                            />
                          </div>
                          <div className="text-content-secondary font-black text-xs mt-5 hidden sm:block">—</div>
                          <div className="flex-1 sm:flex-none space-y-1">
                            <label
                              htmlFor={`close-${day}`}
                              className="text-[11px] font-black text-content-secondary me-1 flex items-center gap-1"
                            >
                              {t("workingHours.closeLabel")}
                              {overnight && (
                                <span className="text-accent font-black">{t("workingHours.nextDay")}</span>
                              )}
                            </label>
                            <Input
                              id={`close-${day}`}
                              type="time"
                              step={300}
                              value={cfg.close_time ?? ""}
                              onChange={(e) => handleChange(day, "close_time", e.target.value)}
                              aria-invalid={Boolean(err)}
                              aria-describedby={err ? `err-${day}` : undefined}
                              className={cn(
                                "h-10 rounded-xl bg-raised border-line font-black text-xs w-full sm:w-32 tabular-nums",
                                err && "border-danger-line focus-visible:ring-danger",
                              )}
                            />
                          </div>
                        </motion.div>
                      ) : (
                        <div className="hidden sm:flex h-10 items-center rounded-xl bg-sunken border border-dashed border-line px-4 text-[11px] font-black text-content-secondary">
                          {t("workingHours.closedNoSlots")}
                        </div>
                      )}

                      <div className="flex items-center justify-between sm:justify-end gap-2 sm:pe-4 sm:border-r border-line bg-raised sm:bg-transparent rounded-xl sm:rounded-none border sm:border-0 p-2 sm:p-0">
                        <div className="flex items-center gap-2">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => confirmCopyAll(day)}
                            title={t("workingHours.copyAllTitle", { day: dayName(day) })}
                            aria-label={t("workingHours.copyAllAria", { day: dayName(day) })}
                            className="h-8 w-8 p-0 rounded-xl border border-line bg-raised hover:bg-sunken"
                          >
                            <Copy size={14} />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleResetDay(day)}
                            title={t("workingHours.resetDayTitle")}
                            aria-label={t("workingHours.resetDayAria", { day: dayName(day) })}
                            className="h-8 w-8 p-0 rounded-xl border border-line bg-raised hover:bg-sunken"
                          >
                            <RotateCcw size={14} />
                          </Button>
                        </div>
                        <div className="h-6 w-px bg-border hidden sm:block" />
                        <div className="flex items-center gap-2">
                          <span className={cn("text-[11px] font-black", cfg.is_open ? "text-accent" : "text-content-secondary")}>
                            {cfg.is_open ? t("workingHours.open") : t("workingHours.closed")}
                          </span>
                          <Switch
                            checked={cfg.is_open}
                            onCheckedChange={() => handleToggle(day)}
                            className="data-[state=checked]:bg-accent"
                            aria-label={t("workingHours.toggleAria", { day: dayName(day) })}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                  {err && (
                    <div
                      id={`err-${day}`}
                      role="alert"
                      className="flex items-center gap-2 rounded-xl border border-danger-line bg-danger px-3 py-2 text-[11px] font-black text-danger"
                    >
                      <AlertTriangle size={14} className="shrink-0" />
                      {errLabel(err)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </PremiumCard>

        <div
          className={cn(
            "rounded-2xl border p-4 flex gap-3 transition-colors",
            isDirty
              ? "border-warning-line bg-warning/80 text-warning"
              : "border-line bg-sunken/30 text-content-secondary",
          )}
        >
          <div
            className={cn(
              "h-9 w-9 rounded-xl flex items-center justify-center shrink-0 border",
              isDirty ? "bg-warning text-white border-warning-line" : "bg-raised text-content-secondary border-line",
            )}
          >
            {isDirty ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}
          </div>
          <div className="min-w-0">
            <div className="text-[11px] font-black leading-none">
              {isDirty ? t("workingHours.dirtyTitle") : t("workingHours.syncedTitle")}
            </div>
            <p className="text-[11px] font-bold leading-relaxed mt-1 opacity-80">
              {isDirty ? t("workingHours.dirtyDesc") : t("workingHours.syncedDesc")}
            </p>
          </div>
        </div>

        <p className="text-center text-[11px] font-bold text-content-secondary">
          {t("workingHours.tip")}
        </p>
      </SettingsSection>

      {/* Shared sticky save bar (same pattern as the shop tab): revert goes
          through the same discard confirmation as before. */}
      <SaveBar
        statusText={
          saving
            ? t("settings.loadingSubtitle")
            : isDirty
              ? t("workingHours.unsavedBadge")
              : t("workingHours.syncedTitle")
        }
        hintText={isDirty ? t("workingHours.dirtyDesc") : undefined}
        dirty={isDirty}
        canSave={isDirty && !hasErrors}
        canRevert={isDirty && !saving}
        saving={saving}
        onRevert={confirmDiscardAll}
        revertLabel={t("workingHours.revert")}
        onSave={() => void handleSave()}
        saveLabel={t("workingHours.saveHours")}
        showShortcutHint={false}
      />

      <ConfirmDialog
        open={Boolean(pending)}
        onOpenChange={(open) => !open && setPending(null)}
        title={
          pending?.kind === "copy-all"
            ? t("workingHours.confirmCopyTitle")
            : pending?.kind === "preset"
              ? t("workingHours.confirmPresetTitle")
              : t("workingHours.confirmDiscardTitle")
        }
        description={
          pending?.kind === "copy-all" && pending
            ? t("workingHours.confirmCopyDesc", { day: dayName(pending.source) })
            : pending?.kind === "preset" && pending
              ? t("workingHours.confirmPresetDesc", { desc: presetDesc(pending.presetId) })
              : t("workingHours.confirmDiscardDesc")
        }
        confirmText={pending?.kind === "discard" ? t("workingHours.revert") : t("workingHours.apply")}
        variant={pending?.kind === "discard" ? "danger" : "primary"}
        onConfirm={runPending}
      />

      <ConfirmDialog
        open={useServerOpen}
        onOpenChange={(open) => setUseServerOpen(open)}
        title={t("settings.conflictUseServerTitle")}
        description={t("settings.conflictUseServerDesc")}
        confirmText={t("settings.conflictUseServer")}
        cancelText={t("settings.goBack")}
        variant="danger"
        onConfirm={applyServerHours}
      />
      <span className="sr-only" aria-live="polite">
        {isDirty ? t("workingHours.srDirty") : t("workingHours.srSaved")}
      </span>
    </div>
  );
};

type WeekTimelineProps = { hours: WorkingHoursMap };

const WeekTimeline = ({ hours }: WeekTimelineProps) => {
  const { t } = useTranslation("owner");
  const dayName = (d: DayKey): string => t(`workingHours.day.${d}`);
  const dayShort = (d: DayKey): string => t(`workingHours.dayShort.${d}`);
  const fmtDur = (minutes: number): string => {
    if (minutes <= 0) return "—";
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    if (m === 0) return t("workingHours.durHour", { h });
    if (h === 0) return t("workingHours.durMin", { m });
    return t("workingHours.durHM", { h, m });
  };
  const [nowTick, setNowTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setNowTick((n) => n + 1), 60_000);
    return () => window.clearInterval(id);
  }, []);
  const blocks = useMemo(() => buildTimeline(hours), [hours]);
  const gaps = useMemo(() => findTimelineGaps(hours), [hours]);
  const coverage = useMemo(() => timelineCoverage(hours), [hours]);
  const todayKey = useMemo(() => dayKeyFor(), []);
  const todayIndex = WORKING_HOURS_DAYS.indexOf(todayKey);
  const nowPosition = useMemo(() => {
    const minuteOfDay = new Date().getHours() * 60 + new Date().getMinutes();
    return ((todayIndex * 24 * 60 + minuteOfDay) / (7 * 24 * 60)) * 100;
  }, [todayIndex, nowTick]);

  return (
    <PremiumCard
      noPadding
      hoverable={false}
      animate={false}
      className="overflow-hidden border-line/60 mb-6"
    >
      <div className="p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h4 className="text-[11px] font-black text-content-secondary flex items-center gap-2">
            <CalendarRange size={14} className="text-accent" /> {t("workingHours.weekTimeline")}
          </h4>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary" className="rounded-full px-2.5 py-1 text-[11px] font-black tabular-nums">
              {t("workingHours.coverage", { pct: coverage })}
            </Badge>
            {gaps.slice(0, 2).map((gap) => (
              <Badge
                key={gap.label}
                variant="warning"
                className="rounded-full px-2.5 py-1 text-[11px] font-black"
              >
                {gap.hours >= 24 ? t("workingHours.gapDays", { days: Math.round((gap.hours / 24) * 10) / 10 }) : t("workingHours.gapHours", { hours: gap.hours })}
              </Badge>
            ))}
          </div>
        </div>

        <div className="relative">
          <div
            className="relative h-11 w-full overflow-hidden rounded-xl border border-line bg-sunken/40"
            role="img"
            aria-label={t("workingHours.coverageAria", { pct: coverage })}
          >
            {blocks.map((block) => (
              <div
                key={`${block.day}-${block.start}`}
                className={cn(
                  "absolute top-0 flex h-full items-center justify-center overflow-hidden border-x border-white/40 text-[8px] font-black transition-all",
                  block.kind === "open"
                    ? block.overnight
                      ? "bg-warning/90 text-white"
                      : "bg-accent/90 text-white"
                    : "bg-border/50",
                )}
                style={{
                  left: `${block.start}%`,
                  width: `${block.width}%`,
                }}
                title={
                  block.kind === "open"
                    ? `${dayName(block.day)} — ${fmtDur(windowMinutes(hours[block.day]))}${block.overnight ? ` • ${t("workingHours.endsNext")}` : ""}`
                    : t("workingHours.closedBlock", { label: dayName(block.day) })
                }
              >
                {block.width > 7 ? (
                  <span className="truncate px-1">
                    {block.overnight ? "🌙 " : ""}
                    {fmtDur(windowMinutes(hours[block.day]))}
                  </span>
                ) : null}
              </div>
            ))}

            {nowPosition >= 0 && nowPosition <= 100 && (
              <div
                className="pointer-events-none absolute top-0 h-full w-0.5 bg-danger"
                style={{ left: `${nowPosition}%` }}
                aria-hidden="true"
              />
            )}
          </div>

          <div className="mt-1.5 grid grid-cols-7 text-center text-[8px] font-black text-content-secondary">
            {WORKING_HOURS_DAYS.map((day) => (
              <span key={day} className={cn(day === todayKey && "text-accent")}>
                {dayShort(day)}
              </span>
            ))}
          </div>
        </div>

        <p className="text-[11px] font-bold text-content-secondary leading-relaxed">
          {t("workingHours.timelineNote")}
        </p>
      </div>
    </PremiumCard>
  );
};

export default WorkingHoursPanel;

import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  BarChart3,
  Bookmark,
  CalendarDays,
  ClipboardList,
  Clock,
  Compass,
  Download,
  FileSpreadsheet,
  History,
  Plane,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  Settings,
  UserCheck,
  Wallet,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/core/utils";
import { PageHeader, PremiumCard } from "@/components/shared/PremiumUI";
import type {
  AttendanceArea,
  AttendanceRecord,
  AttendanceViewMode,
  SavedAttendanceView,
} from "@/features/attendance/types";
import {
  createAttendanceSavedView,
  deleteAttendanceSavedView,
  listAttendanceSavedViews,
  updateAttendanceSavedView,
} from "@/features/attendance/api/savedViews";

export type { SavedAttendanceView } from "@/features/attendance/types";
import {
  ATTENDANCE_AREAS,
  ATTENDANCE_SUB_TABS,
  scheduledAttendanceRate,
  type TranslateFn,
} from "@/features/attendance/utils/attendance";

const VIEW_ICONS: Record<AttendanceViewMode, typeof BarChart3> = {
  today: UserCheck,
  register: FileSpreadsheet,
  leaves: Plane,
  calendar: CalendarDays,
  analytics: BarChart3,
  penalties: Receipt,
  archive: History,
};

const AREA_ICONS: Record<AttendanceArea, typeof BarChart3> = {
  today: UserCheck,
  records: ClipboardList,
  leaves: Plane,
  financial: Wallet,
};

/** Title block only — actions (search, dates, export, refresh, settings)
 *  live in the command bar below the KPI strip. `onShowTour` adds the subtle
 *  re-run button for the guided tour (optional: other consumers unaffected). */
export function AttendancePageHeader({
  t,
  onShowTour,
}: {
  t: TranslateFn;
  onShowTour?: () => void;
}) {
  return (
    <PageHeader
      title={t("attendance.title")}
      subtitle={t("attendance.subtitle")}
      actions={
        onShowTour ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 gap-1.5 rounded-xl text-content-secondary"
            onClick={onShowTour}
            aria-label={t("attendance.tour.reopen")}
          >
            <Compass size={15} aria-hidden="true" />
            <span className="hidden sm:inline">{t("attendance.tour.reopen")}</span>
          </Button>
        ) : undefined
      }
    />
  );
}

export function AttendanceStatsCards({
  todayRecords,
  lateEmployees,
  absence,
  loading,
  t,
}: {
  todayRecords: AttendanceRecord[];
  lateEmployees: AttendanceRecord[];
  absence?: { rows: Array<{ scheduled: boolean; state: string }> } | null;
  loading?: boolean;
  t: TranslateFn;
}) {
  const presentNow = todayRecords.filter(
    (r) => r.status === "in" || r.status === "break" || r.status === "break_end",
  ).length;
  const totalHours = todayRecords.reduce(
    (acc, r) => acc + Number(r.stats?.totalHours || 0),
    0,
  );
  // Rate over SCHEDULED staff (checked-in / scheduled today), from the same
  // absence payload the Today tab renders. Null (nobody scheduled / payload
  // missing) shows a dash rather than a fabricated percentage.
  const attendanceRate = scheduledAttendanceRate(absence?.rows);

  const items = [
    {
      title: t("attendance.kpiPresent"),
      value: String(presentNow),
      hint: t("attendance.kpiPresentHint"),
      icon: UserCheck,
      tone: "text-accent bg-accent/10 border-accent/10",
    },
    {
      title: t("attendance.kpiLate"),
      value: String(lateEmployees.length),
      hint: t("attendance.kpiLateHint"),
      icon: AlertCircle,
      tone: "text-warning bg-warning-bg border-warning-line",
    },
    {
      title: t("attendance.kpiHours"),
      value: totalHours.toFixed(1),
      hint: t("attendance.kpiHoursHint"),
      icon: Clock,
      tone: "text-info bg-info-bg border-info-line",
    },
    {
      title: t("attendance.kpiAttendanceRate"),
      value: attendanceRate === null ? "—" : `${attendanceRate}%`,
      hint: t("attendance.kpiRateHint"),
      icon: BarChart3,
      tone: "text-success bg-success-bg border-success-line",
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <PremiumCard
            key={item.title}
            className="group relative overflow-hidden rounded-2xl border border-line bg-raised/90 p-4 shadow-sm transition-shadow hover:shadow-md"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-bold text-content-secondary">
                  {item.title}
                </p>
                {loading ? (
                  <>
                    <div className="mt-2 h-9 w-16 animate-pulse rounded-lg bg-sunken" />
                    <div className="mt-2 h-3 w-24 animate-pulse rounded bg-sunken" />
                  </>
                ) : (
                  <>
                    <p className="mt-2 text-3xl font-black tracking-tight text-content tabular-nums">
                      {item.value}
                    </p>
                    <p className="mt-1 text-xs font-semibold text-content-secondary">{item.hint}</p>
                  </>
                )}
              </div>
              <div
                className={cn(
                  "flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border",
                  item.tone,
                )}
              >
                <Icon size={20} />
              </div>
            </div>
          </PremiumCard>
        );
      })}
    </div>
  );
}

interface SegmentedItem {
  id: string;
  label: string;
  icon: typeof BarChart3;
  /** Panel this tab controls; omitted for area tabs that host sub-tabs. */
  controlsId?: string;
}

/** ARIA tablist with roving tabindex + direction-aware Arrow/Home/End
 *  activation, shared by the area nav and the sub-tab rows. */
function SegmentedTabs({
  items,
  value,
  onChange,
  ariaLabel,
  size = "md",
}: {
  items: SegmentedItem[];
  value: string;
  onChange: (id: string) => void;
  ariaLabel: string;
  size?: "md" | "sm";
}) {
  const onTabListKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const ids = items.map((m) => m.id);
    const idx = ids.indexOf(value);
    const isRtl =
      typeof document !== "undefined" && document.documentElement.dir === "rtl";
    const forwardKey = isRtl ? "ArrowLeft" : "ArrowRight";
    const backwardKey = isRtl ? "ArrowRight" : "ArrowLeft";
    let next: number | null = null;
    if (e.key === forwardKey) next = (idx + 1) % ids.length;
    else if (e.key === backwardKey) next = (idx - 1 + ids.length) % ids.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = ids.length - 1;
    if (next === null) return;
    e.preventDefault();
    const nextId = ids[next];
    onChange(nextId);
    requestAnimationFrame(() => {
      document.getElementById(`attendance-tab-${nextId}`)?.focus();
    });
  };

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      onKeyDown={onTabListKeyDown}
      className={cn(
        "flex gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
        size === "md"
          ? "rounded-2xl border border-line bg-raised/70 p-1.5 shadow-sm"
          : "rounded-xl border border-line bg-sunken/50 p-1",
      )}
    >
      {items.map((item) => {
        const Icon = item.icon;
        const active = value === item.id;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            aria-controls={item.controlsId}
            id={`attendance-tab-${item.id}`}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(item.id)}
            className={cn(
              "flex min-w-fit items-center gap-2 rounded-xl font-bold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
              size === "md" ? "px-3.5 py-2.5 text-sm" : "px-3 py-2 text-xs",
              active
                ? "bg-accent text-primary-foreground shadow-sm"
                : "text-content-secondary hover:bg-muted/40 hover:text-content",
            )}
          >
            <Icon size={size === "md" ? 16 : 14} />
            <span>{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function AttendanceAreaNav({
  area,
  onChange,
  t,
}: {
  area: AttendanceArea;
  onChange: (area: AttendanceArea) => void;
  t: TranslateFn;
}) {
  return (
    <SegmentedTabs
      size="md"
      ariaLabel={t("attendance.title")}
      value={area}
      onChange={(id) => onChange(id as AttendanceArea)}
      items={ATTENDANCE_AREAS.map((a) => ({
        id: a.id,
        label: t(a.labelKey),
        icon: AREA_ICONS[a.id],
        controlsId:
          a.id === "records" || a.id === "financial"
            ? undefined
            : `attendance-panel-${a.id}`,
      }))}
    />
  );
}

export function AttendanceSubNav({
  area,
  sub,
  onChange,
  t,
}: {
  area: AttendanceArea;
  sub: AttendanceViewMode;
  onChange: (sub: AttendanceViewMode) => void;
  t: TranslateFn;
}) {
  const subs = ATTENDANCE_SUB_TABS[area];
  if (!subs) return null;
  return (
    <SegmentedTabs
      size="sm"
      ariaLabel={t("attendance.title")}
      value={sub}
      onChange={(id) => onChange(id as AttendanceViewMode)}
      items={subs.map((s) => ({
        id: s.id,
        label: t(s.labelKey),
        icon: VIEW_ICONS[s.id],
        controlsId: `attendance-panel-${s.id}`,
      }))}
    />
  );
}

const SAVED_VIEWS_KEY = "salon-attendance-saved-views";

function loadSavedViews(): SavedAttendanceView[] {
  try {
    const raw = localStorage.getItem(SAVED_VIEWS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (v): v is SavedAttendanceView =>
        !!v &&
        typeof v === "object" &&
        typeof (v as SavedAttendanceView).name === "string" &&
        typeof (v as SavedAttendanceView).startDate === "string" &&
        typeof (v as SavedAttendanceView).endDate === "string",
    );
  } catch {
    return [];
  }
}

function persistSavedViews(views: SavedAttendanceView[]) {
  try {
    localStorage.setItem(SAVED_VIEWS_KEY, JSON.stringify(views));
  } catch {
    // Storage unavailable (private mode/quota): views just won't persist.
  }
}

/** Command bar: employee search, date window, saved views, export
 *  (PDF/CSV), refresh and settings — one operator surface for the page. */
export function AttendanceCommandBar({
  searchTerm,
  onSearchChange,
  startDate,
  onStartDateChange,
  endDate,
  onEndDateChange,
  onExportPDF,
  onExportCSV,
  onRefresh,
  loading,
  onShowSettings,
  area,
  sub,
  onApplySavedView,
  t,
}: {
  searchTerm: string;
  onSearchChange: (value: string) => void;
  startDate: string;
  onStartDateChange: (value: string) => void;
  endDate: string;
  onEndDateChange: (value: string) => void;
  onExportPDF: () => void;
  onExportCSV: () => void;
  onRefresh: () => void;
  loading?: boolean;
  onShowSettings: () => void;
  area: AttendanceArea;
  sub?: AttendanceViewMode;
  onApplySavedView: (view: SavedAttendanceView) => void;
  t: TranslateFn;
}) {
  // Server saved views are the source of truth (per user, synced across
  // devices); localStorage remains the offline fallback — same hybrid the
  // HR roster uses. Pre-existing local views migrate up once.
  const [localViews, setLocalViews] = useState<SavedAttendanceView[]>(() =>
    loadSavedViews(),
  );
  const [showSaveForm, setShowSaveForm] = useState(false);
  const [viewName, setViewName] = useState("");
  const queryClient = useQueryClient();
  const serverQuery = useQuery({
    queryKey: ["attendance-saved-views"],
    queryFn: listAttendanceSavedViews,
    retry: 1,
  });
  const serverViews = serverQuery.data;
  const views = serverViews ?? localViews;
  const migratedRef = useRef(false);

  useEffect(() => {
    if (migratedRef.current || !serverQuery.data) return;
    migratedRef.current = true;
    if (serverQuery.data.length === 0 && localViews.length > 0) {
      void (async () => {
        try {
          for (const v of localViews) {
            await createAttendanceSavedView(v);
          }
          await queryClient.invalidateQueries({
            queryKey: ["attendance-saved-views"],
          });
        } catch {
          // Keep serving the local copies.
        }
      })();
    }
  }, [serverQuery.data, localViews, queryClient]);

  const saveView = async () => {
    const name = viewName.trim();
    if (!name) return;
    const entry: Omit<SavedAttendanceView, "id"> = {
      name,
      area,
      sub,
      startDate,
      endDate,
      searchTerm,
    };
    if (serverViews) {
      try {
        const existing = serverViews.find((v) => v.name === name);
        if (existing?.id != null) {
          await updateAttendanceSavedView(existing.id, entry);
        } else {
          await createAttendanceSavedView(entry);
        }
        await queryClient.invalidateQueries({
          queryKey: ["attendance-saved-views"],
        });
        setViewName("");
        setShowSaveForm(false);
        return;
      } catch {
        // Fall through to the local copy.
      }
    }
    const next = [...localViews.filter((v) => v.name !== name), entry];
    setLocalViews(next);
    persistSavedViews(next);
    setViewName("");
    setShowSaveForm(false);
  };

  const removeView = async (view: SavedAttendanceView) => {
    if (serverViews && view.id != null) {
      try {
        await deleteAttendanceSavedView(view.id);
        await queryClient.invalidateQueries({
          queryKey: ["attendance-saved-views"],
        });
        return;
      } catch {
        // Fall through to local removal.
      }
    }
    const next = localViews.filter((v) => v.name !== view.name);
    setLocalViews(next);
    persistSavedViews(next);
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-raised/70 p-2 shadow-sm">
        <div className="relative min-w-[180px] flex-1">
          <Search
            size={16}
            className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-content-secondary"
          />
          <Input
            value={searchTerm}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={t("attendance.searchEmployee")}
            aria-label={t("attendance.searchEmployee")}
            className="h-10 rounded-xl ps-9"
          />
        </div>
        <Input
          type="date"
          aria-label={t("attendance.from")}
          value={startDate}
          onChange={(e) => onStartDateChange(e.target.value)}
          className="h-10 w-[152px] rounded-xl"
        />
        <Input
          type="date"
          aria-label={t("attendance.to")}
          value={endDate}
          onChange={(e) => onEndDateChange(e.target.value)}
          className="h-10 w-[152px] rounded-xl"
        />
        <Button
          variant="outline"
          size="sm"
          className="h-10 gap-2 rounded-xl"
          onClick={() => setShowSaveForm((v) => !v)}
          aria-expanded={showSaveForm}
        >
          <Bookmark size={16} />
          <span className="hidden sm:inline">{t("attendance.savedViews")}</span>
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="h-10 gap-2 rounded-xl"
          onClick={onExportCSV}
        >
          <FileSpreadsheet size={16} />
          <span className="hidden sm:inline">{t("attendance.exportCsv")}</span>
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="h-10 gap-2 rounded-xl"
          onClick={onExportPDF}
        >
          <Download size={16} />
          <span className="hidden sm:inline">{t("attendance.exportPdf")}</span>
        </Button>
        <Button
          size="sm"
          className="h-10 gap-2 rounded-xl shadow-sm"
          onClick={onRefresh}
          disabled={loading}
        >
          <RefreshCw size={16} className={cn(loading && "animate-spin")} />
          <span>{t("attendance.refresh")}</span>
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="h-10 gap-2 rounded-xl"
          onClick={onShowSettings}
          aria-label={t("attendance.settings")}
        >
          <Settings size={16} />
          <span className="hidden sm:inline">{t("attendance.settings")}</span>
        </Button>
      </div>

      {(showSaveForm || views.length > 0) && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-raised/50 px-3 py-2">
          {views.map((view) => (
            <span
              key={String(view.id ?? view.name)}
              className="inline-flex items-center gap-1 rounded-full border border-line bg-sunken py-1 pe-1 ps-3 text-xs font-bold text-content"
            >
              <button
                type="button"
                onClick={() => onApplySavedView(view)}
                className="transition-colors hover:text-accent"
              >
                {view.name}
              </button>
              <button
                type="button"
                onClick={() => void removeView(view)}
                aria-label={`${t("attendance.deleteView")}: ${view.name}`}
                className="flex h-5 w-5 items-center justify-center rounded-full text-content-secondary transition-colors hover:text-danger"
              >
                <X size={12} />
              </button>
            </span>
          ))}
          {showSaveForm && (
            <span className="inline-flex items-center gap-2">
              <Input
                value={viewName}
                onChange={(e) => setViewName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void saveView();
                }}
                placeholder={t("attendance.viewNamePlaceholder")}
                aria-label={t("attendance.saveCurrentView")}
                className="h-9 w-[220px] rounded-xl"
              />
              <Button
                size="sm"
                className="h-9 gap-1.5 rounded-xl"
                onClick={() => void saveView()}
                disabled={!viewName.trim()}
              >
                <Plus size={14} />
                <span>{t("attendance.saveCurrentView")}</span>
              </Button>
            </span>
          )}
        </div>
      )}
    </div>
  );
}

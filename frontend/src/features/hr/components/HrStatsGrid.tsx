import { useNavigate } from "react-router-dom";
import {
  Archive,
  Ban,
  CalendarCheck,
  CheckCircle2,
  FileClock,
  ShieldAlert,
  Users,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/core/utils";
import type { HrStats, HrStatusFilter } from "@/features/hr/types";

/**
 * The roster's one readout, as a slim bar — not five billboards.
 *
 * The numbers are states, not attendance, and each label says which kind:
 * `active` can work today, `suspended` is administratively suspended, and
 * "on leave today" comes from approved leave / time-off rows — never from
 * `status`. Suspended and on-leave were one number here once; a person off
 * work for either reason looked identical, and the owner planned cover for
 * the wrong absence.
 *
 * Counts are clickable filters where a filter exists (team / active /
 * suspended), and the archive cell stays the one way into the archive page.
 */

type Tone = "default" | "success" | "warning" | "danger";

const VALUE_TONE: Record<Tone, string> = {
  default: "text-content",
  success: "text-success",
  warning: "text-warning",
  danger: "text-danger",
};

const ICON_TONE: Record<Tone, string> = {
  default: "border-line bg-sunken text-content-secondary",
  success: "border-success-line bg-success-bg text-success",
  warning: "border-warning-line bg-warning-bg text-warning",
  danger: "border-danger-line bg-danger-bg text-danger",
};

const CELL_CLASS =
  "flex min-h-[44px] items-center gap-2.5 bg-raised px-3 py-2 text-start sm:min-h-[52px] sm:gap-3 sm:px-4 sm:py-3";

export default function HrStatsGrid({
  stats,
  loading = false,
  onSelectFilter,
}: {
  stats: HrStats;
  loading?: boolean;
  onSelectFilter?: (filter: HrStatusFilter) => void;
}) {
  const { t } = useTranslation("owner");
  const navigate = useNavigate();

  // "On the team" = everyone except leavers. Suspended people stay in it.
  const teamSize = Math.max(stats.total - stats.resigned, 0);
  const onLeaveToday = stats.onLeaveToday ?? 0;
  const contractsSoon = stats.contractsExpiring30 ?? 0;
  const docsExpired = stats.documentsExpired ?? 0;

  const cells: Array<{
    key: string;
    label: string;
    value: number;
    icon: typeof Users;
    tone: Tone;
    filter?: HrStatusFilter;
  }> = [
    {
      key: "team",
      label: t("hr.statOnTeam"),
      value: teamSize,
      icon: Users,
      tone: "default",
      filter: "all",
    },
    {
      key: "active",
      label: t("hr.activeNow"),
      value: stats.active,
      icon: CheckCircle2,
      tone: "success",
      filter: "active",
    },
    {
      key: "on-leave",
      label: t("hr.statOnLeaveToday"),
      value: onLeaveToday,
      icon: CalendarCheck,
      tone: onLeaveToday > 0 ? "warning" : "default",
    },
    {
      key: "suspended",
      label: t("hr.statusSuspended"),
      value: stats.suspended,
      icon: Ban,
      tone: stats.suspended > 0 ? "danger" : "default",
      filter: "suspended",
    },
    {
      key: "contracts",
      label: t("hr.statContractsSoon"),
      value: contractsSoon,
      icon: FileClock,
      tone: contractsSoon > 0 ? "warning" : "default",
    },
    {
      key: "documents",
      label: t("hr.statDocsExpired"),
      value: docsExpired,
      icon: ShieldAlert,
      tone: docsExpired > 0 ? "danger" : "default",
    },
  ];

  const renderBody = (
    label: string,
    value: number | string,
    Icon: typeof Users,
    tone: Tone,
  ) => (
    <>
      <span
        className={cn(
          "hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg border min-[480px]:flex",
          ICON_TONE[tone],
        )}
      >
        <Icon size={16} aria-hidden="true" />
      </span>
      <span className="min-w-0">
        <span
          className={cn(
            "block text-lg font-bold leading-tight tabular-nums sm:text-xl",
            loading ? "text-content-tertiary" : VALUE_TONE[tone],
          )}
        >
          {loading ? "—" : value}
        </span>
        <span className="block text-xs font-medium leading-tight text-content-secondary">
          {label}
        </span>
      </span>
    </>
  );

  return (
    <div
      className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-4 xl:grid-cols-7"
      aria-busy={loading}
      data-testid="hr-stat-cards"
    >
      {cells.map((cell) => {
        if (cell.filter && onSelectFilter) {
          return (
            <button
              key={cell.key}
              type="button"
              onClick={() => onSelectFilter(cell.filter as HrStatusFilter)}
              className={cn(
                CELL_CLASS,
                "transition-colors hover:bg-sunken focus-visible:relative focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent",
              )}
            >
              {renderBody(cell.label, cell.value, cell.icon, cell.tone)}
            </button>
          );
        }
        return (
          <div key={cell.key} className={CELL_CLASS}>
            {renderBody(cell.label, cell.value, cell.icon, cell.tone)}
          </div>
        );
      })}

      <button
        type="button"
        onClick={() => navigate("/manager/hr/archive")}
        aria-label={`${t("hr.statArchive")}: ${stats.resigned}`}
        className={cn(
          CELL_CLASS,
          "transition-colors hover:bg-sunken focus-visible:relative focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent",
        )}
      >
        {renderBody(t("hr.statArchive"), stats.resigned, Archive, "default")}
      </button>
    </div>
  );
}

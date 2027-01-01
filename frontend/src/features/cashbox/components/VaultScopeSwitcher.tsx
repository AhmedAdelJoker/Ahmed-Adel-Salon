import { Archive, CalendarDays } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/core/utils";

export type VaultScope = "current" | "archive";

interface VaultScopeSwitcherProps {
  scope: VaultScope;
  onScopeChange: (scope: VaultScope) => void;
  currentYear: number;
  archiveYears: number[];
  archiveYear: number;
  onArchiveYearChange: (year: number) => void;
  labels: {
    group: string;
    currentYear: string;
    archive: string;
    archiveYear: string;
  };
}

/**
 * Current-year vs archive scope for the vault month rail.
 *
 * The current scope always means "the salon's current year", while the
 * archive exposes every year that has data, starting at the first movement.
 */
export function VaultScopeSwitcher({
  scope,
  onScopeChange,
  currentYear,
  archiveYears,
  archiveYear,
  onArchiveYearChange,
  labels,
}: VaultScopeSwitcherProps) {
  const buttonClass = (active: boolean) =>
    cn(
      "inline-flex h-10 items-center gap-1.5 rounded-lg px-3 text-xs font-black transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/40",
      active ? "bg-raised text-content-accent shadow-soft" : "text-content-secondary hover:text-content",
    );

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div
        className="inline-flex rounded-xl border border-line bg-sunken/50 p-1"
        role="group"
        aria-label={labels.group}
      >
        <button
          type="button"
          aria-pressed={scope === "current"}
          onClick={() => onScopeChange("current")}
          className={buttonClass(scope === "current")}
        >
          <CalendarDays size={13} aria-hidden />
          {labels.currentYear.replace("{{year}}", String(currentYear))}
        </button>
        <button
          type="button"
          aria-pressed={scope === "archive"}
          onClick={() => onScopeChange("archive")}
          className={buttonClass(scope === "archive")}
        >
          <Archive size={13} aria-hidden />
          {labels.archive}
        </button>
      </div>
      {scope === "archive" && archiveYears.length > 0 ? (
        <Select value={String(archiveYear)} onValueChange={(value) => onArchiveYearChange(Number(value))}>
          <SelectTrigger className="h-10 w-32 rounded-xl text-xs font-bold" aria-label={labels.archiveYear}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {archiveYears.map((year) => (
              <SelectItem key={year} value={String(year)}>{year}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
    </div>
  );
}

export default VaultScopeSwitcher;

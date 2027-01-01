import { useState } from "react";
import {
  Bookmark,
  Download,
  FileClock,
  LayoutGrid,
  List as ListIcon,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/core/utils";
import { useTranslation } from "react-i18next";
import { JOB_TITLES } from "@/features/hr/utils/constants";
import { jobTitleLabel } from "@/features/hr/utils/helpers";
import type { HrStatusFilter, HrViewMode, SavedView } from "@/features/hr/types";

export type HrFilterCounts = {
  all: number;
  active: number;
  suspended: number;
};

/**
 * The board's controls in one bar: who to look for, which state to keep, and
 * how densely to read it.
 *
 * Search goes to the server (`q`), which is why the state chips sit next to it
 * rather than above it: a filter that sees one page and a filter that sees the
 * roster must not look like the same control. The chips carry their counts so
 * the owner knows what waiting behind each one before clicking it, and the
 * range says what this page is showing instead of leaving the count to the
 * pagination footer.
 */
export default function HrToolbar({
  searchTerm,
  setSearchTerm,
  statusFilter,
  setStatusFilter,
  jobTitleFilter = "",
  setJobTitleFilter,
  activeView,
  setActiveView,
  resultCount,
  totalCount,
  page,
  size,
  counts,
  onRefresh,
  onExport,
  savedViews = [],
  onApplySavedView,
  onSaveSavedView,
  onDeleteSavedView,
  departments = [],
  departmentFilter = "",
  onDepartmentChange,
  contractSoonOnly = false,
  onToggleContractSoon,
  documentState = "",
  onDocumentStateChange,
  refreshing = false,
  searchPending = false,
}: {
  searchTerm: string;
  setSearchTerm: (v: string) => void;
  statusFilter: HrStatusFilter;
  setStatusFilter: (v: HrStatusFilter) => void;
  jobTitleFilter?: string;
  setJobTitleFilter?: (v: string) => void;
  activeView: HrViewMode;
  setActiveView: (v: HrViewMode) => void;
  resultCount: number;
  totalCount: number;
  page: number;
  size: number;
  counts?: HrFilterCounts;
  onRefresh?: () => void;
  onExport?: () => void;
  savedViews?: SavedView[];
  onApplySavedView?: (view: SavedView) => void;
  onSaveSavedView?: (name: string) => void;
  onDeleteSavedView?: (id: string) => void;
  departments?: string[];
  departmentFilter?: string;
  onDepartmentChange?: (value: string) => void;
  contractSoonOnly?: boolean;
  onToggleContractSoon?: (value: boolean) => void;
  documentState?: string;
  onDocumentStateChange?: (value: string) => void;
  refreshing?: boolean;
  searchPending?: boolean;
}) {
  const { t } = useTranslation("owner");
  const [menuOpen, setMenuOpen] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [viewName, setViewName] = useState("");

  const filters: Array<{
    value: HrStatusFilter;
    label: string;
    count?: number;
  }> = [
    { value: "all", label: t("hr.filterAll"), count: counts?.all },
    { value: "active", label: t("hr.statusActive"), count: counts?.active },
    {
      value: "suspended",
      label: t("hr.statusSuspended"),
      count: counts?.suspended,
    },
  ];

  const rangeStart =
    totalCount === 0 || resultCount === 0 ? 0 : (page - 1) * size + 1;
  const rangeEnd = Math.min((page - 1) * size + resultCount, totalCount);

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-line bg-raised p-3 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex flex-1 flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1 sm:max-w-sm">
          <Search
            className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 text-content-tertiary"
            size={16}
            aria-hidden="true"
          />
          <Input
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={t("hr.searchPlaceholder")}
            aria-label={t("hr.searchPlaceholder")}
            className="h-10 rounded-lg border-line bg-sunken ps-10 pe-10 text-sm font-semibold text-content placeholder:text-content-tertiary focus:border-accent focus:bg-raised"
          />
          {searchPending ? (
            <Loader2
              size={14}
              className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 animate-spin text-accent"
              aria-hidden="true"
            />
          ) : (
            searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm("")}
                aria-label={t("hr.clearSearch")}
                className="absolute end-0.5 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-md text-content-tertiary transition-colors hover:bg-sunken hover:text-content focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <X size={14} />
              </button>
            )
          )}
        </div>

        {setJobTitleFilter && (
          <Select
            value={jobTitleFilter || "all"}
            onValueChange={(value) =>
              setJobTitleFilter(value === "all" ? "" : value)
            }
          >
            <SelectTrigger
              aria-label={t("hr.jobTitle")}
              className="h-10 w-full rounded-lg border-line bg-sunken text-xs font-semibold text-content-secondary focus:border-accent focus:bg-raised sm:w-44"
            >
              <SelectValue placeholder={t("hr.jobTitle")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("hr.filterAll")}</SelectItem>
              {JOB_TITLES.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {jobTitleLabel(option.value, t)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        {onDepartmentChange && (
          <Select
            value={departmentFilter || "all"}
            onValueChange={(value) =>
              onDepartmentChange(value === "all" ? "" : value)
            }
          >
            <SelectTrigger
              aria-label={t("hr.departmentLabel")}
              className="h-10 w-full rounded-lg border-line bg-sunken text-xs font-semibold text-content-secondary focus:border-accent focus:bg-raised sm:w-40"
            >
              <SelectValue placeholder={t("hr.departmentLabel")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("hr.filterAll")}</SelectItem>
              {departments.map((dept) => (
                <SelectItem key={dept} value={dept}>
                  {dept}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        {onDocumentStateChange && (
          <Select
            value={documentState || "all"}
            onValueChange={(value) =>
              onDocumentStateChange(value === "all" ? "" : value)
            }
          >
            <SelectTrigger
              aria-label={t("hr.documentState")}
              className="h-10 w-full rounded-lg border-line bg-sunken text-xs font-semibold text-content-secondary focus:border-accent focus:bg-raised sm:w-44"
            >
              <SelectValue placeholder={t("hr.documentState")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("hr.filterAll")}</SelectItem>
              <SelectItem value="missing">{t("hr.noDocuments")}</SelectItem>
              <SelectItem value="expired">{t("hr.hasExpiredDocs")}</SelectItem>
            </SelectContent>
          </Select>
        )}

        <div
          className="flex flex-wrap items-center gap-1"
          role="group"
          aria-label={t("hr.filterLabel")}
        >
          {filters.map((filter) => {
            const pressed = statusFilter === filter.value;
            return (
              <button
                key={filter.value}
                type="button"
                onClick={() => setStatusFilter(filter.value)}
                aria-pressed={pressed}
                className={cn(
                  "inline-flex h-10 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors",
                  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                  pressed
                    ? "border-accent-600 bg-accent-600 text-white"
                    : "border-line bg-raised text-content-secondary hover:bg-sunken hover:text-content",
                )}
              >
                <span>{filter.label}</span>
                {typeof filter.count === "number" && (
                  <span
                    className={cn(
                      "rounded px-1 py-px font-mono text-xs tabular-nums",
                      pressed ? "bg-white/15" : "bg-sunken text-content-tertiary",
                    )}
                  >
                    {filter.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {onToggleContractSoon && (
          <button
            type="button"
            aria-pressed={contractSoonOnly}
            onClick={() => onToggleContractSoon(!contractSoonOnly)}
            className={cn(
              "inline-flex h-10 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors",
              "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
              contractSoonOnly
                ? "border-accent-600 bg-accent-600 text-white"
                : "border-line bg-raised text-content-secondary hover:bg-sunken hover:text-content",
            )}
          >
            <FileClock size={14} aria-hidden="true" />
            {t("hr.contractsSoonFilter")}
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 sm:gap-3">
        <span
          className="font-mono text-xs tabular-nums text-content-tertiary"
          aria-live="polite"
        >
          {searchPending
            ? t("hr.searchPending")
            : t("hr.showingRange", {
                from: rangeStart,
                to: rangeEnd,
                total: totalCount,
              })}
        </span>

        {(onApplySavedView || onSaveSavedView) && (
          <>
            <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  className="h-10 gap-1.5 rounded-lg border-line bg-raised px-3 text-xs font-semibold text-content-secondary hover:text-content"
                >
                  <Bookmark size={15} aria-hidden="true" />
                  <span className="hidden xl:inline">{t("hr.savedViews")}</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                {savedViews.length === 0 ? (
                  <div className="px-2 py-1.5 text-xs font-medium leading-relaxed text-content-secondary">
                    {t("hr.noSavedViews")}
                  </div>
                ) : (
                  savedViews.map((view) => (
                    <div key={view.id} className="flex items-center gap-1 px-1 py-0.5">
                      <button
                        type="button"
                        className="flex h-10 min-w-0 flex-1 items-center rounded-md px-2 text-start text-sm font-semibold text-content transition-colors hover:bg-sunken"
                        onClick={() => {
                          onApplySavedView?.(view);
                          setMenuOpen(false);
                        }}
                      >
                        <span className="truncate">{view.name}</span>
                      </button>
                      <button
                        type="button"
                        aria-label={t("hr.deleteSavedView")}
                        title={t("hr.deleteSavedView")}
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-content-tertiary transition-colors hover:bg-danger-bg hover:text-danger"
                        onClick={() => onDeleteSavedView?.(view.id)}
                      >
                        <Trash2 size={15} aria-hidden="true" />
                      </button>
                    </div>
                  ))
                )}
                {onSaveSavedView && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onSelect={() => {
                        setMenuOpen(false);
                        setViewName("");
                        setSaveOpen(true);
                      }}
                    >
                      <Bookmark size={15} className="me-2" aria-hidden="true" />
                      {t("hr.saveCurrentView")}
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
            <Dialog open={saveOpen} onOpenChange={setSaveOpen}>
              <DialogContent className="rounded-2xl border-line bg-raised p-6 shadow-premium sm:max-w-sm">
                <DialogHeader>
                  <DialogTitle className="text-base font-black text-content">
                    {t("hr.saveCurrentView")}
                  </DialogTitle>
                </DialogHeader>
                <Input
                  autoFocus
                  value={viewName}
                  onChange={(e) => setViewName(e.target.value)}
                  placeholder={t("hr.viewName")}
                  aria-label={t("hr.viewName")}
                  className="h-11 rounded-xl border-line bg-sunken px-3 text-sm font-semibold text-content focus-visible:border-accent focus-visible:bg-raised"
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && viewName.trim()) {
                      onSaveSavedView?.(viewName);
                      setViewName("");
                      setSaveOpen(false);
                    }
                  }}
                />
                <DialogFooter className="gap-2 sm:gap-0">
                  <Button
                    variant="outline"
                    onClick={() => setSaveOpen(false)}
                    className="h-11 rounded-xl px-5 text-sm font-bold"
                  >
                    {t("hr.cancel")}
                  </Button>
                  <Button
                    disabled={!viewName.trim()}
                    onClick={() => {
                      onSaveSavedView?.(viewName);
                      setViewName("");
                      setSaveOpen(false);
                    }}
                    className="h-11 rounded-xl bg-accent-600 px-5 text-sm font-bold text-white hover:bg-accent-700"
                  >
                    {t("hr.saveCurrentView")}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </>
        )}

        {onExport && (
          <Button
            variant="outline"
            size="icon"
            onClick={onExport}
            title={t("hr.exportCsv")}
            aria-label={t("hr.exportCsv")}
            className="h-10 w-10 rounded-lg border-line bg-raised text-content-secondary hover:text-content"
          >
            <Download size={16} aria-hidden="true" />
          </Button>
        )}

        {onRefresh && (
          <Button
            variant="outline"
            size="icon"
            onClick={onRefresh}
            disabled={refreshing}
            title={t("hr.refresh")}
            aria-label={t("hr.refresh")}
            className="h-10 w-10 rounded-lg border-line bg-raised text-content-secondary hover:text-content"
          >
            <RefreshCw
              size={15}
              className={cn(refreshing && "animate-spin")}
              aria-hidden="true"
            />
          </Button>
        )}

        <div
          className="flex items-center gap-1 rounded-lg border border-line bg-sunken p-1"
          role="group"
          aria-label={t("hr.viewLabel")}
        >
          {[
            {
              mode: "cards" as HrViewMode,
              icon: LayoutGrid,
              label: t("hr.gridView"),
            },
            {
              mode: "table" as HrViewMode,
              icon: ListIcon,
              label: t("hr.listView"),
            },
          ].map((view) => (
            <button
              key={view.mode}
              type="button"
              onClick={() => setActiveView(view.mode)}
              aria-pressed={activeView === view.mode}
              title={view.label}
              className={cn(
                "flex h-10 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                activeView === view.mode
                  ? "bg-raised text-content shadow-sm"
                  : "text-content-tertiary hover:text-content-secondary",
              )}
            >
              <view.icon size={14} aria-hidden="true" />
              <span className="hidden sm:inline">{view.label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

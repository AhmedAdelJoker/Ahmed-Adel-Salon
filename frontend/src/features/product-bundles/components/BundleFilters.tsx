import { RotateCcw, Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PremiumCard } from "@/components/shared/PremiumUI";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatNumber } from "@/lib/core/utils";

export interface BundleFiltersProps {
  searchTerm: string;
  onSearchChange: (value: string) => void;
  statusFilter: string;
  onStatusChange: (value: string) => void;
  filteredCount: number;
  totalCount: number;
  hasActiveFilters: boolean;
  onReset: () => void;
}

/** Search + status filter over the loaded offers, with a live count pill. */
export function BundleFilters({
  searchTerm,
  onSearchChange,
  statusFilter,
  onStatusChange,
  filteredCount,
  totalCount,
  hasActiveFilters,
  onReset,
}: BundleFiltersProps) {
  const { t } = useTranslation("owner");

  return (
    <PremiumCard className="p-4 sm:p-5">
      <div className="flex items-center gap-2 mb-3">
        <Search size={14} className="text-accent" />
        <span className="text-xs font-black text-content-secondary">{t("productBundles.searchFilter")}</span>
        {hasActiveFilters && (
          <Button
            variant="ghost"
            size="sm"
            onClick={onReset}
            className="me-auto h-8 gap-1 rounded-xl text-xs font-black"
          >
            <RotateCcw size={12} /> {t("productBundles.reset")}
          </Button>
        )}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1.6fr_1fr_auto]">
        <div className="space-y-1.5">
          <label htmlFor="bundle-search" className="text-xs font-bold text-content-secondary">
            {t("productBundles.searchAria")}
          </label>
          <div className="relative">
            <Search className="absolute start-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-content-secondary" />
            <Input
              id="bundle-search"
              value={searchTerm}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={t("productBundles.searchPlaceholder")}
              aria-label={t("productBundles.searchAria")}
              className="h-11 ps-10 rounded-xl bg-sunken border-line font-bold"
            />
          </div>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="bundle-status" className="text-xs font-bold text-content-secondary">
            {t("productBundles.statusFilter")}
          </label>
          <Select value={statusFilter} onValueChange={onStatusChange}>
            <SelectTrigger id="bundle-status" className="h-11 w-full rounded-xl bg-sunken border-line font-bold">
              <SelectValue placeholder={t("productBundles.statusShort")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("productBundles.statusAll")}</SelectItem>
              <SelectItem value="active">{t("productBundles.statusActive")}</SelectItem>
              <SelectItem value="inactive">{t("productBundles.statusInactive")}</SelectItem>
              <SelectItem value="public">{t("productBundles.statusPublic")}</SelectItem>
              <SelectItem value="archived">{t("productBundles.statusArchived")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-end">
          <Badge variant="primary" className="rounded-full h-11 px-5 text-xs font-black tabular-nums">
            {t("productBundles.countLabel", {
              filtered: formatNumber(filteredCount),
              total: formatNumber(totalCount),
            })}
          </Badge>
        </div>
      </div>
    </PremiumCard>
  );
}

export default BundleFilters;

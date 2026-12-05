import { useId } from "react";
import { Search, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { getPaymentLabel } from "@/features/cashbox/utils/cashboxHelpers";
import type { CashDirectionTab } from "@/features/cashbox/hooks/useCashbox";

interface FullWidthFilterBarProps {
  searchTerm: string;
  setSearchTerm: (value: string) => void;
  direction: CashDirectionTab;
  setDirection: (value: CashDirectionTab) => void;
  paymentMethod: string;
  setPaymentMethod: (value: string) => void;
  typeFilter: string;
  setTypeFilter: (value: string) => void;
  totalCount: number;
  hasActiveFilters: boolean;
  onClear: () => void;
  TYPE_LABEL_KEYS: Record<string, string>;
}

const DIRECTIONS: Array<{ id: CashDirectionTab; key: string }> = [
  { id: "all", key: "cashbox.tabAll" },
  { id: "in", key: "cashbox.tabIn" },
  { id: "out", key: "cashbox.tabOut" },
  { id: "voided", key: "cashbox.tabVoided" },
];

export function FullWidthFilterBar({
  searchTerm,
  setSearchTerm,
  direction,
  setDirection,
  paymentMethod,
  setPaymentMethod,
  typeFilter,
  setTypeFilter,
  totalCount,
  hasActiveFilters,
  onClear,
  TYPE_LABEL_KEYS,
}: FullWidthFilterBarProps) {
  const { t } = useTranslation("owner");
  const id = useId();
  const triggerClass = "h-11 w-full rounded-xl border-line bg-raised px-3 text-xs font-bold";

  return (
    <div className="rounded-2xl border border-line bg-raised p-3 shadow-soft">
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-[minmax(15rem,1.4fr)_10rem_11rem_11rem_auto]">
        <div className="relative min-w-0 xl:col-auto">
          <Label htmlFor={`${id}-search`} className="sr-only">{t("cashbox.mockLedgerSearch")}</Label>
          <Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-content-tertiary" />
          <Input
            id={`${id}-search`}
            value={searchTerm}
            onChange={(event) => setSearchTerm(event.target.value)}
            placeholder={t("cashbox.mockLedgerSearch")}
            className="h-11 rounded-xl border-line bg-sunken/40 ps-9 text-xs"
          />
        </div>

        <div className="min-w-0">
          <Label htmlFor={`${id}-direction`} className="sr-only">{t("cashbox.filterDirection")}</Label>
          <Select value={direction} onValueChange={(value) => setDirection(value as CashDirectionTab)}>
            <SelectTrigger id={`${id}-direction`} className={triggerClass}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DIRECTIONS.map((item) => (
                <SelectItem key={item.id} value={item.id}>{t(item.key)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="min-w-0">
          <Label htmlFor={`${id}-type`} className="sr-only">{t("cashbox.typeAll")}</Label>
          <Select value={typeFilter} onValueChange={setTypeFilter}>
            <SelectTrigger id={`${id}-type`} className={triggerClass}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("cashbox.typeAll")}</SelectItem>
              {Object.entries(TYPE_LABEL_KEYS).map(([value, labelKey]) => (
                <SelectItem key={value} value={value}>{t(`cashbox.${labelKey}`)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="min-w-0">
          <Label htmlFor={`${id}-method`} className="sr-only">{t("cashbox.methodAll")}</Label>
          <Select value={paymentMethod} onValueChange={setPaymentMethod}>
            <SelectTrigger id={`${id}-method`} className={triggerClass}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("cashbox.methodAll")}</SelectItem>
              <SelectItem value="cash">{getPaymentLabel("cash", t)}</SelectItem>
              <SelectItem value="non_cash">{getPaymentLabel("non_cash", t)}</SelectItem>
              <SelectItem value="card">{getPaymentLabel("card", t)}</SelectItem>
              <SelectItem value="bank_transfer">{getPaymentLabel("bank_transfer", t)}</SelectItem>
              <SelectItem value="wallet">{getPaymentLabel("wallet", t)}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="flex items-center justify-between gap-2 sm:col-span-2 xl:col-span-1 xl:justify-end">
          <span className="rounded-full border border-line bg-sunken px-3 py-1.5 text-[11px] font-bold tabular-nums text-content-secondary">
            {t("cashbox.mockMovements", { total: totalCount })}
          </span>
          {hasActiveFilters && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onClear}
              className="h-10 gap-1 rounded-xl px-2.5 text-xs font-bold text-danger-content hover:text-danger-content"
            >
              <X size={13} aria-hidden />
              {t("cashbox.clearFilters")}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

export default FullWidthFilterBar;

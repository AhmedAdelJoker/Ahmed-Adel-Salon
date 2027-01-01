import { useTranslation } from "react-i18next";

import { currencyLabel } from "@/lib/core/currency";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/core/utils";
import { usePayrollMoney, type PayrollDisplayCurrency } from "@/features/payroll/hooks/usePayrollMoney";

/**
 * Display-currency switch for the payroll screens. Stored amounts stay EGP;
 * this only changes how figures are presented (see usePayrollMoney).
 */
export function PayrollCurrencyControl({ className }: { className?: string }) {
  const { t } = useTranslation("owner");
  const money = usePayrollMoney();

  return (
    <Select
      value={money.currency}
      onValueChange={(value) => money.setCurrency(value as PayrollDisplayCurrency)}
    >
      <SelectTrigger
        aria-label={t("payroll.displayCurrency")}
        className={cn("h-9 w-[7.5rem] rounded-xl border-line bg-sunken px-2.5 text-[11px] font-black print:hidden", className)}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {money.currencies.map((code) => (
          <SelectItem key={code} value={code}>
            {code} · {currencyLabel(code)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export default PayrollCurrencyControl;

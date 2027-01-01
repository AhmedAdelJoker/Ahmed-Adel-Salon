import { AlertTriangle, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";

export function TransactionError({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { t } = useTranslation("owner");
  return (
    <div role="alert" className="flex flex-col items-center gap-3 rounded-2xl border border-danger-line bg-danger-bg px-5 py-6 text-center sm:flex-row sm:justify-between sm:text-start">
      <div className="flex min-w-0 items-center gap-3">
        <AlertTriangle aria-hidden className="shrink-0 text-danger-content" size={20} />
        <div>
          <p className="text-sm font-black text-danger-content">{t("cashbox.txLoadError")}</p>
          <p className="mt-1 text-xs font-bold text-danger-content/85">{message}</p>
        </div>
      </div>
      <Button variant="outline" size="sm" onClick={onRetry} className="h-10 shrink-0 gap-1.5 rounded-xl text-xs">
        <RefreshCw size={13} aria-hidden /> {t("cashbox.retry")}
      </Button>
    </div>
  );
}

export function LedgerLoading({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} aria-busy="true" className="space-y-2 rounded-2xl border border-line bg-raised p-4">
      {[0, 1, 2, 3].map((row) => (
        <div key={row} className="flex items-center gap-3 rounded-xl border border-line bg-sunken/30 p-3">
          <div className="size-9 animate-pulse rounded-xl bg-sunken" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="h-3 w-1/3 animate-pulse rounded bg-sunken" />
            <div className="h-3 w-2/3 animate-pulse rounded bg-sunken" />
          </div>
          <div className="h-6 w-20 animate-pulse rounded-lg bg-sunken" />
        </div>
      ))}
    </div>
  );
}
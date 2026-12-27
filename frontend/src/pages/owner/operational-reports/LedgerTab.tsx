import { useTranslation } from "react-i18next";

import { LedgerTable, OpPanel } from "@/features/operational-reports";
import type { useOperationalReports } from "@/features/operational-reports";
import { History } from "lucide-react";

type ReportsModel = ReturnType<typeof useOperationalReports>;

/** Ledger tab of the reports hub: the server-paginated cash movement ledger. */
export function LedgerTab({ model }: { model: ReportsModel }) {
  const { t } = useTranslation("owner");
  const {
    failures, ledgerRows, ledgerError, exportLedgerCsv, ledgerTotal,
    ledgerPage, ledgerPageSize, setLedgerPage, setLedgerPageSize,
    ledgerQuery, setLedgerQuery, ledgerDirection, setLedgerDirection,
    ledgerVoidedCount, ledgerVoidedValue, ledgerLoading,
  } = model;

  return (
    <div role="tabpanel" id="oprep-panel-ledger" aria-labelledby="oprep-tab-ledger" tabIndex={0} className="focus:outline-none">
      <OpPanel
        title={t("opRep.history.title")}
        subtitle={t("opRep.history.subtitle", { count: ledgerTotal })}
        icon={History}
        unavailable={failures.cash}
      >
        <LedgerTable
          rows={ledgerRows}
          unavailable={failures.cash}
          onExport={() => void exportLedgerCsv()}
          serverTotal={ledgerTotal}
          page={ledgerPage}
          pageSize={ledgerPageSize}
          onPageChange={setLedgerPage}
          onPageSizeChange={setLedgerPageSize}
          query={ledgerQuery}
          onQueryChange={setLedgerQuery}
          filter={ledgerDirection}
          onFilterChange={setLedgerDirection}
          voidedCount={ledgerVoidedCount}
          voidedValue={ledgerVoidedValue}
          loading={ledgerLoading}
          error={ledgerError}
        />
      </OpPanel>
    </div>
  );
}

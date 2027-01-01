import { CohortRetentionPanel } from "@/features/operational-reports";

/**
 * Customers tab of the reports hub.
 *
 * The retention panel is all-time by contract: the page's range bar above
 * does not scope it (the panel says so itself).
 */
export function CustomersTab({ locale }: { locale: string }) {
  return (
    <div role="tabpanel" id="oprep-panel-customers" aria-labelledby="oprep-tab-customers" tabIndex={0} className="focus:outline-none">
      <CohortRetentionPanel locale={locale} />
    </div>
  );
}

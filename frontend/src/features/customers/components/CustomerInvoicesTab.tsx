/** Customers CustomerInvoicesTab (moved from CustomerDetail page, no logic changes). */
import { Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/core/utils";
import { Money } from "@/components/shared/Money";
import { moneyToNumber } from "@/features/invoices/utils/invoice";
import { getInvoiceStatusConfig } from "@/features/customers/utils/customer";
import { TabsContent } from "@/components/ui/tabs";
import { useTranslation } from "react-i18next";
import { Pagination, createPaginationState } from "@/components/shared/Pagination";
import { TableCard } from "@/components/shared/TableCard";
import { TABLE_PAGE_SIZE, usePagedRows } from "@/lib/ui/tablePagination";

export default function CustomerInvoicesTab({
  invoices,
  loading,
  onViewInvoice,
}: {
  invoices: any[];
  loading: boolean;
  /** When provided, every row gets a details button. The dialog itself lives
   * on the page: `InvoiceDetailsDialog` belongs to the invoices feature's
   * public API, and pages may import cross-feature barrels. */
  onViewInvoice?: (invoice: (typeof invoices)[number]) => void;
}) {
  const { t, i18n } = useTranslation("customers");
  const dateLocale = i18n.language.startsWith("ar") ? "ar-EG" : "en-GB";
  const { pageRows, page, setPage, total } = usePagedRows(
    invoices,
    TABLE_PAGE_SIZE,
  );

  return (
    <TabsContent value="invoices" className="mt-4">
      <TableCard
        title={t("invoices.title", { defaultValue: t("invoices.tableInvoice") })}
        count={invoices.length}
        loading={loading}
        empty={!loading && invoices.length === 0}
        emptyTitle={t("invoices.noInvoices")}
        emptyDescription={t("invoices.emptyMessage")}
        footer={
          total > TABLE_PAGE_SIZE ? (
            <Pagination
              paginator={createPaginationState({
                page,
                size: TABLE_PAGE_SIZE,
                total,
              })}
              onPageChange={setPage}
              showSizeChanger={false}
              locale={i18n.language.startsWith("ar") ? "ar" : "en"}
            />
          ) : undefined
        }
      >
        {!loading && invoices.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[500px] text-end">
              <thead>
                <tr className="border-b border-line bg-sunken/50">
                  <th className="px-3 py-2 text-[10px] font-black uppercase text-content-secondary">
                    {t("invoices.tableInvoice")}
                  </th>
                  <th className="px-3 py-2 text-[10px] font-black uppercase text-content-secondary">
                    {t("invoices.tableDate")}
                  </th>
                  <th className="px-3 py-2 text-[10px] font-black uppercase text-content-secondary">
                    {t("invoices.tableAmount")}
                  </th>
                  <th className="px-3 py-2 text-[10px] font-black uppercase text-content-secondary">
                    {t("invoices.tableStatus")}
                  </th>
                  {onViewInvoice && (
                    <th className="px-3 py-2 text-[10px] font-black uppercase text-content-secondary">
                      <span className="sr-only">{t("invoices.actions")}</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-border/30">
                {pageRows.map((inv) => {
                  const conf = getInvoiceStatusConfig(inv);
                  return (
                    <tr key={inv.id} className="hover:bg-sunken/30">
                      <td className="px-3 py-2 text-xs font-black text-content">
                        {inv.invoice_no || `#${inv.id}`}
                      </td>
                      <td className="px-3 py-2 text-xs font-bold text-content-secondary">
                        {new Date(inv.created_at).toLocaleDateString(
                          dateLocale,
                        )}
                      </td>
                      <td className="px-3 py-2 text-xs font-black text-success">
                        <Money value={moneyToNumber(inv.total_amount)} />
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={cn(
                            "text-[9px] font-black px-2 py-1 rounded-lg",
                            conf.bg,
                            conf.color,
                          )}
                        >
                          {t(conf.label)}
                        </span>
                      </td>
                      {onViewInvoice && (
                        <td className="px-3 py-2">
                          <Button
                            variant="secondary"
                            size="icon"
                            className="h-8 w-8 rounded-lg"
                            title={t("invoices.details")}
                            aria-label={t("invoices.details")}
                            onClick={() => onViewInvoice(inv)}
                          >
                            <Eye size={15} />
                          </Button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </TableCard>
    </TabsContent>
  );
}

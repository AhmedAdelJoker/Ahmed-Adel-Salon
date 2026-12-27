/** Customers CustomerHeader (moved from Customers page, no logic changes). */
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "react-hot-toast";
import { Archive, FileDown, FileUp, Plus, Users } from "lucide-react";
import { Button } from "@/components/ui";
import { PageHeader } from "@/components/shared/PremiumUI";
import { importService } from "@/features/customers";

export default function CustomerHeader({
  isManagerOrOwner,
  canImport,
  canExport,
  onExport,
  onArchive,
  onCreate,
  onImported,
}: {
  isManagerOrOwner: boolean;
  /** Matches POST /imports/customers (owner/manager incl. accountant). */
  canImport: boolean;
  /** Matches the export policy gate (owner/manager incl. accountant by default). */
  canExport: boolean;
  onExport: (type: string) => void;
  onArchive: () => void;
  onCreate: () => void;
  onImported: () => Promise<void>;
}) {
  const { t } = useTranslation("customers");
  const fileInputRef = useRef<any>(null);

  async function handleImport(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      await importService.importCustomers(file);
      await onImported();
    } catch (error) {
      console.error("Import error:", error);
      toast.error(t("header.importError"));
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }
  return (
      <PageHeader
        title={t("page.title")}
        subtitle={t("page.subtitle")}
        icon={Users}
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleImport}
              className="hidden"
              accept=".csv, .xlsx, .xls"
            />
            {canImport && (
              <Button
                variant="outline"
                onClick={() => fileInputRef.current?.click()}
                className="h-10 rounded-xl px-3 text-xs"
              >
                <FileUp size={14} className="ms-1.5" /> {t("header.import")}
              </Button>
            )}
            {canExport && (
              <>
                <Button
                  variant="outline"
                  onClick={() => onExport("excel")}
                  className="h-10 rounded-xl px-3 text-xs"
                >
                  <FileDown size={14} className="ms-1.5" /> {t("header.export")}
                </Button>
                {/* useCustomersList already routes "csv" to the CSV endpoint;
                    the button was the only missing piece (CUST-31). */}
                <Button
                  variant="outline"
                  onClick={() => onExport("csv")}
                  className="h-10 rounded-xl px-3 text-xs"
                >
                  <FileDown size={14} className="ms-1.5" /> {t("header.exportCsv")}
                </Button>
              </>
            )}
            {isManagerOrOwner && (
              <Button
                variant="outline"
                onClick={onArchive}
                className="h-10 rounded-xl px-3 text-xs"
              >
                <Archive size={14} className="ms-1.5" /> {t("header.archive")}
              </Button>
            )}
            <Button
              variant="primary"
              onClick={onCreate}
              className="h-10 rounded-xl px-3 text-xs"
            >
              <Plus size={14} className="ms-1.5" /> {t("header.create")}
            </Button>
          </div>
        }
      />
  );
}

import { useTranslation } from "react-i18next";

import { ConfirmDialog } from "@/components/shared/ConfirmDialog";

interface DialogState {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  loading?: boolean;
}

/**
 * The archive's two destructive confirmations: one record, or the whole
 * selected set. The page keeps the mutations; the dialogs only render them.
 */
export function ArchiveDeleteDialogs({
  single,
  bulk,
}: {
  single: DialogState;
  bulk: DialogState & { count: number };
}) {
  const { t } = useTranslation("owner");

  return (
    <>
      <ConfirmDialog
        open={single.open}
        onOpenChange={single.onOpenChange}
        title={t("payrollArch.deleteTitle")}
        description={t("payrollArch.deleteDesc")}
        onConfirm={single.onConfirm}
        loading={single.loading}
      />

      <ConfirmDialog
        open={bulk.open}
        onOpenChange={bulk.onOpenChange}
        title={t("payrollArch.bulkDeleteTitle")}
        description={t("payrollArch.bulkDeleteDesc", { count: bulk.count })}
        onConfirm={bulk.onConfirm}
        confirmText={t("payrollArch.bulkDeleteSelected")}
        cancelText={t("payrollArch.close")}
        loading={bulk.loading}
      />
    </>
  );
}

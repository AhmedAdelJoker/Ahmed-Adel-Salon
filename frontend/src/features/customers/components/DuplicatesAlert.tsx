/** Customers DuplicatesAlert — counts come from GET /customers/stats. */
import { Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTranslation } from "react-i18next";

export default function DuplicatesAlert({
  groupCount,
  customerCount,
  truncated = false,
  onMerge,
}: {
  groupCount: number;
  customerCount: number;
  /** More duplicates may exist beyond what was scanned/counted. */
  truncated?: boolean;
  onMerge?: () => void;
}) {
  const { t } = useTranslation("customers");
  if (groupCount === 0) return null;
  return (
        <div
          className="p-4 rounded-2xl bg-warning/5 border border-warning/20"
          role="alert"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-warning/10 flex items-center justify-center shrink-0">
              <Users size={18} className="text-warning" />
            </div>
            <div className="flex-1">
              <p className="text-sm font-black text-content">
                {t("duplicatesAlert.title", { groupCount })}
              </p>
              <p className="text-[11px] font-bold text-content-secondary">
                {t("duplicatesAlert.hint")}
              </p>
              {truncated && (
                <p className="mt-1 text-[11px] font-bold text-warning">
                  {t("duplicatesAlert.truncated")}
                </p>
              )}
            </div>
            <span className="text-xs font-black tabular-nums text-warning bg-warning/10 px-3 py-1 rounded-lg">
              {t("duplicatesAlert.count", { customerCount })}
            </span>
            {onMerge && (
              <Button
                variant="outline"
                onClick={onMerge}
                className="h-9 rounded-xl px-3 text-[11px] shrink-0"
              >
                {t("duplicatesAlert.merge")}
              </Button>
            )}
          </div>
        </div>
  );
}

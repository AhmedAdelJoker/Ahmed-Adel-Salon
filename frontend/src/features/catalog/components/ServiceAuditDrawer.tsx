/** Drawer showing the backend activity log for one service. */
import { useEffect, useState } from "react";
import { History, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import api from "@/services/api";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/core/utils";
import type { ServiceRecord } from "@/types/catalog";

type LogRow = {
  id: number;
  action?: string;
  entity_id?: string | number | null;
  description?: string | null;
  created_at?: string | null;
};

const actionKey = (action = "") => {
  if (action.includes("CREATE")) return "catalog.audit.create";
  if (action.includes("DELETE")) return "catalog.audit.remove";
  return "catalog.audit.update";
};

export default function ServiceAuditDrawer({
  service,
  open,
  onOpenChange,
}: {
  service: ServiceRecord | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t, i18n } = useTranslation("owner");
  const [rows, setRows] = useState<LogRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  const load = async () => {
    if (!service) return;
    setLoading(true);
    setError(false);
    try {
      const response = await api.get("/activity-logs", {
        params: { entity_type: "Service", page_size: 100, page: 1 },
      });
      const items = Array.isArray(response?.data?.items) ? response.data.items : [];
      const serviceId = String(service.id);
      setRows(
        items.filter(
          (row: LogRow) =>
            String(row.entity_id ?? "") === serviceId ||
            String(row.description ?? "").includes(serviceId),
        ),
      );
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) void load();
  }, [open, service?.id]);

  const changeLine = (description: string) => {
    const parts = description.split("| changes: ");
    if (parts.length < 2) return null;
    try {
      const changes = JSON.parse(parts[1].split(" | extra:")[0]);
      const oldPrice = changes?.old?.price;
      const newPrice = changes?.new?.price;
      if (oldPrice === undefined || newPrice === undefined) return null;
      return t("catalog.audit.priceChange", {
        from: formatCurrency(oldPrice),
        to: formatCurrency(newPrice),
      });
    } catch {
      return null;
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="!fixed !inset-y-0 !end-0 !left-auto !top-0 !m-0 !h-full !max-h-none !w-[min(94vw,520px)] !max-w-none !translate-x-0 !translate-y-0 !rounded-none !rounded-s-3xl overflow-y-auto border-line bg-raised p-6 shadow-2xl data-[state=closed]:!animate-none data-[state=open]:!animate-none">
        <DialogHeader className="text-start">
          <DialogTitle className="flex items-center gap-2 text-xl font-black text-content">
            <History size={18} aria-hidden="true" />
            {t("catalog.audit.title")}
          </DialogTitle>
          <DialogDescription className="text-xs font-bold text-content-secondary">
            {service?.name_ar || service?.name} · {t("catalog.audit.subtitle")}
          </DialogDescription>
        </DialogHeader>

        <div className="mt-4 flex justify-end">
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading} className="h-9 rounded-xl text-xs font-black">
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} aria-hidden="true" />
            {t("catalog.header.refresh")}
          </Button>
        </div>

        {error ? (
          <p className="mt-6 text-sm font-bold text-danger">{t("catalog.audit.loadError")}</p>
        ) : loading ? (
          <div className="mt-6 space-y-3">
            {[0, 1, 2].map((key) => (
              <div key={key} className="h-16 animate-pulse rounded-xl bg-sunken" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <p className="mt-6 text-sm font-bold text-content-secondary">{t("catalog.audit.empty")}</p>
        ) : (
          <ul className="mt-6 space-y-3">
            {rows.map((row) => {
              const priceLine = changeLine(row.description || "");
              return (
                <li key={row.id} className="rounded-xl border border-line bg-sunken/40 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs font-black text-content">
                      {t(actionKey(row.action))}
                    </span>
                    <span className="text-[10px] font-bold tabular-nums text-content-secondary" dir="ltr">
                      {row.created_at
                        ? new Date(row.created_at).toLocaleString(
                            i18n.language.startsWith("ar") ? "ar-EG" : "en-US",
                          )
                        : "—"}
                    </span>
                  </div>
                  {priceLine && (
                    <p className="mt-2 text-xs font-bold text-accent" dir="ltr">{priceLine}</p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}

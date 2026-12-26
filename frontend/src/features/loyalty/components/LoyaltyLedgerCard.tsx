import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { ContentPanel } from "@/components/shared/PremiumUI";
import { Badge } from "@/components/ui/badge";
import api from "@/services/api";
import { formatNumber } from "@/lib/core/utils";

type Summary = {
  earned_points: number;
  redeemed_points: number;
  expired_points: number;
  outstanding_points: number;
  active_customers: number;
};

type Entry = {
  id: number;
  customer_name: string | null;
  invoice_id: number | null;
  entry_type: string;
  points: number;
  balance_after: number | null;
  created_at: string | null;
};

const typeBadge: Record<string, "success" | "warning" | "danger" | "secondary"> = {
  earn: "success",
  redeem: "warning",
  expire: "danger",
  adjust: "secondary",
};

export function LoyaltyLedgerCard() {
  const { t, i18n } = useTranslation("owner");
  const [summary, setSummary] = useState<Summary | null>(null);
  const [items, setItems] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        setLoading(true);
        const [sRes, lRes] = await Promise.all([
          api.get("/reports/loyalty-summary"),
          api.get("/reports/loyalty-ledger", { params: { page: 1, page_size: 8 } }),
        ]);
        if (!alive) return;
        setSummary(sRes.data);
        setItems(lRes.data?.items ?? []);
      } catch {
        if (!alive) return;
        setSummary(null);
        setItems([]);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const fmtDate = (iso: string | null) => {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "—";
    return d.toLocaleString(i18n.language === "ar" ? "ar-EG" : "en-US", {
      dateStyle: "short",
      timeStyle: "short",
    });
  };

  const typeLabel = (type: string) => {
    const key = `loyalty.ledgerType${type.charAt(0).toUpperCase()}${type.slice(1)}`;
    const v = t(key);
    return v === key ? type : v;
  };

  return (
    <ContentPanel title={t("loyalty.ledgerTitle")} subtitle={t("loyalty.ledgerSubtitle")}>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5 mb-4">
        {[
          { label: t("loyalty.ledgerEarned"), value: summary?.earned_points ?? 0 },
          { label: t("loyalty.ledgerRedeemed"), value: summary?.redeemed_points ?? 0 },
          { label: t("loyalty.ledgerExpired"), value: summary?.expired_points ?? 0 },
          { label: t("loyalty.ledgerOutstanding"), value: summary?.outstanding_points ?? 0 },
          { label: t("loyalty.ledgerCustomers"), value: summary?.active_customers ?? 0 },
        ].map((card) => (
          <div key={card.label} className="rounded-xl border border-line bg-sunken/30 px-3 py-2.5">
            <div className="text-[11px] font-bold text-content-secondary">{card.label}</div>
            <div className="mt-1 text-lg font-black tabular-nums text-content">
              {loading ? "—" : formatNumber(Number(card.value || 0))}
            </div>
          </div>
        ))}
      </div>

      <div className="overflow-x-auto rounded-xl border border-line">
        <table className="min-w-full text-sm">
          <thead className="bg-sunken/40 text-content-secondary">
            <tr>
              <th className="px-3 py-2 text-start text-[11px] font-bold">{t("loyalty.ledgerType")}</th>
              <th className="px-3 py-2 text-start text-[11px] font-bold">{t("loyalty.ledgerCustomer")}</th>
              <th className="px-3 py-2 text-start text-[11px] font-bold">{t("loyalty.ledgerPoints")}</th>
              <th className="px-3 py-2 text-start text-[11px] font-bold">{t("loyalty.ledgerBalance")}</th>
              <th className="px-3 py-2 text-start text-[11px] font-bold">{t("loyalty.ledgerDate")}</th>
            </tr>
          </thead>
          <tbody>
            {!loading && items.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-8 text-center text-sm font-medium text-content-secondary">
                  {t("loyalty.ledgerEmpty")}
                </td>
              </tr>
            ) : (
              items.map((entry) => (
                <tr key={entry.id} className="border-t border-line/60">
                  <td className="px-3 py-2">
                    <Badge variant={typeBadge[entry.entry_type] ?? "secondary"} className="rounded-full text-[10px]">
                      {typeLabel(entry.entry_type)}
                    </Badge>
                    {entry.invoice_id ? (
                      <span className="ms-2 text-[11px] text-content-tertiary">#{entry.invoice_id}</span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 font-medium text-content">{entry.customer_name || "—"}</td>
                  <td className="px-3 py-2 font-black tabular-nums text-content">
                    {entry.points > 0 ? "+" : ""}
                    {formatNumber(entry.points)}
                  </td>
                  <td className="px-3 py-2 tabular-nums text-content-secondary">
                    {entry.balance_after == null ? "—" : formatNumber(entry.balance_after)}
                  </td>
                  <td className="px-3 py-2 text-[12px] text-content-secondary">{fmtDate(entry.created_at)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </ContentPanel>
  );
}

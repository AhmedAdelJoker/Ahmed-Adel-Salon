import { useQuery } from "@tanstack/react-query";
import api from "@/services/api";
import type { InventoryInsights } from "@/features/inventory";

/**
 * Fetches the shelf analytics behind the redesigned inventory screen.
 *
 * A failure here never breaks the page: the KPIs fall back to the plain
 * `/products/summary` numbers and the insights panel shows its own empty
 * state. Throwing through the page would turn one nice-to-have chart into a
 * museum of red text above the stock table.
 *
 * React Query (INV-02): the previous raw `useEffect` + `api.get` fired a second
 * request on every StrictMode remount. `useQuery` dedupes and caches like the
 * rest of the inventory reads, so the panel loads once.
 */
export function useInventoryInsights(days = 60, limit = 4) {
  const query = useQuery({
    queryKey: ["inventory", "insights", days, limit],
    queryFn: async () => {
      const res = await api.get("/products/insights", {
        params: { days, limit },
      });
      return res.data as InventoryInsights;
    },
    retry: 1,
  });

  return {
    insights: query.data ?? null,
    loading: query.isPending,
    refresh: query.refetch,
  };
}

export default useInventoryInsights;

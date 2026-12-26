import { useCallback, useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "react-hot-toast";

import api from "@/services/api";
import { adaptList } from "@/services/apiAdapter";
import { loadErrorMessage } from "@/lib/core/asyncError";
import { posQueryKeys } from "@/features/pos/api/posQueryKeys";
import type { TranslateFn } from "@/i18n";
import type {
  BarberRecord,
  BusinessSettingsRecord,
  CategoryRecord,
  OfferRecord,
  ProductRecord,
  ServiceRecord,
} from "@/features/pos/types";

interface CatalogCore {
  services: ServiceRecord[];
  barbers: BarberRecord[];
  categories: CategoryRecord[];
  businessSettings: BusinessSettingsRecord | null;
}

/**
 * The till catalogue, in the same two phases the hand-rolled loader used:
 *
 * - Phase 1 (blocking): services + POS staff + categories + settings. A
 *   dead services/employees call is fatal — the till would render with
 *   nothing to sell. Categories/settings degrade to empty/null.
 * - Phase 2 (background): products + offers. A failure toasts but never
 *   bricks the register; whatever phase 1 loaded stays sellable.
 *
 * `/employees/pos` (not `/employees`): the full roster carries payroll data
 * and is manage-employees-only, so cashiers got 403 here. The POS copy
 * returns identity + service links for active, show_in_pos staff.
 * Customers are deliberately NOT preloaded: the till resolves them from
 * the optional phone number on demand.
 */
async function fetchCatalogCore(): Promise<CatalogCore> {
  const [servicesRes, employeesRes, categoriesRes, settingsRes] =
    await Promise.all([
      api.get("/services", { params: { limit: 1000 } }),
      api.get("/employees/pos", { params: { limit: 1000 } }),
      api.get("/service-categories").catch(() => ({ data: [] })),
      api.get("/business-settings").catch(() => ({ data: null })),
    ]);

  return {
    services: adaptList(servicesRes),
    barbers: adaptList(employeesRes),
    categories: adaptList(categoriesRes),
    businessSettings: (settingsRes?.data || settingsRes || null) as BusinessSettingsRecord | null,
  };
}

async function fetchCatalogProducts(): Promise<ProductRecord[]> {
  const response = await api.get("/products", { params: { limit: 1000 } });
  return adaptList(response).map((p: ProductRecord) => ({
    ...p,
    price: p.sell_price ?? p.price ?? 0,
  }));
}

async function fetchCatalogOffers(): Promise<OfferRecord[]> {
  const response = await api.get("/offers/active", { params: { limit: 1000 } });
  return adaptList(response);
}

export function usePOSCatalogQuery(t: TranslateFn) {
  const queryClient = useQueryClient();

  const coreQuery = useQuery({
    queryKey: posQueryKeys.catalogCore(),
    queryFn: fetchCatalogCore,
    staleTime: 30_000,
    retry: false,
  });

  const productsQuery = useQuery({
    queryKey: posQueryKeys.catalogProducts(),
    queryFn: fetchCatalogProducts,
    enabled: coreQuery.isSuccess,
    staleTime: 30_000,
    retry: false,
  });

  const offersQuery = useQuery({
    queryKey: posQueryKeys.catalogOffers(),
    queryFn: fetchCatalogOffers,
    enabled: coreQuery.isSuccess,
    staleTime: 30_000,
    retry: false,
  });

  const toastRef = useRef({ core: 0, products: 0, offers: 0 });
  useEffect(() => {
    if (coreQuery.error && coreQuery.errorUpdatedAt !== toastRef.current.core) {
      toastRef.current.core = coreQuery.errorUpdatedAt;
      toast.error(t("logic.sync_failed"));
    }
  }, [coreQuery.error, coreQuery.errorUpdatedAt, t]);

  useEffect(() => {
    if (productsQuery.error && productsQuery.errorUpdatedAt !== toastRef.current.products) {
      toastRef.current.products = productsQuery.errorUpdatedAt;
      toast.error(t("logic.products_error"));
    }
  }, [productsQuery.error, productsQuery.errorUpdatedAt, t]);

  useEffect(() => {
    if (offersQuery.error && offersQuery.errorUpdatedAt !== toastRef.current.offers) {
      toastRef.current.offers = offersQuery.errorUpdatedAt;
      toast.error(t("logic.offers_error"));
    }
  }, [offersQuery.error, offersQuery.errorUpdatedAt, t]);

  const fetchData = useCallback(async () => {
    await queryClient.invalidateQueries({
      queryKey: ["pos", "catalog"],
      refetchType: "active",
    });
  }, [queryClient]);

  return {
    categories: coreQuery.data?.categories ?? [],
    services: coreQuery.data?.services ?? [],
    barbers: coreQuery.data?.barbers ?? [],
    businessSettings: coreQuery.data?.businessSettings ?? null,
    products: productsQuery.data ?? [],
    offers: offersQuery.data ?? [],
    loading: coreQuery.isPending,
    catalogError: coreQuery.error
      ? loadErrorMessage(coreQuery.error, t("logic.pos_data"))
      : null,
    fetchData,
  };
}

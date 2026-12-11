import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "react-hot-toast";
import { useTranslation } from "react-i18next";
import api from "@/services/api";
import { formatCurrency } from "@/lib/core/utils";

function getErrMsg(err: unknown, fallback: string) {
  const ax = err as { response?: { data?: { detail?: string; message?: string; error?: string } }; message?: string };
  return ax?.response?.data?.detail || ax?.response?.data?.message || ax?.response?.data?.error || ax?.message || fallback;
}

export interface BundleProductLine {
  product_id: number | string;
  name: string;
  quantity: number;
  price: number | string;
}

export interface BundleFormData {
  name: string;
  name_ar: string;
  description_ar: string;
  offer_price: string;
  image_url: string | null;
  is_active: boolean;
  is_public: boolean;
  /** Optimistic-lock expectation while editing; null on create. */
  version: number | null;
  products: BundleProductLine[];
  serviceIds: (number | string)[];
  startDate: string;
  endDate: string;
}

export interface OfferProductRow {
  id: number;
  product_id: number;
  product_name?: string;
  product_price?: number | string;
  quantity?: number | string;
}

export interface OfferRow {
  id: number;
  name?: string;
  name_ar?: string;
  description_ar?: string;
  offer_price?: number | string;
  original_price?: number | string;
  discount_percentage?: number | string;
  image_url?: string | null;
  is_active?: boolean;
  is_public?: boolean;
  is_archived?: boolean;
  version?: number | null;
  updated_at?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  services?: Array<{ id: number | string }>;
  offer_products?: OfferProductRow[];
}

export interface OfferSummary {
  total: number;
  active: number;
  inactive: number;
  published: number;
  archived: number;
  avg_discount: number;
}

export interface CatalogProduct {
  id: number;
  name: string;
  sell_price?: number | string;
  cost_price?: number | string;
  quantity?: number | string;
  min_quantity_alert?: number | string;
  is_archived?: boolean;
  [key: string]: unknown;
}

export interface CatalogService {
  id: number | string;
  name?: string;
  name_ar?: string;
  duration_minutes?: number;
}

export interface ProductBundlesQuery {
  searchTerm: string;
  statusFilter: string;
  page: number;
  pageSize: number;
}

const DEFAULT_BUNDLES_QUERY: ProductBundlesQuery = {
  searchTerm: "",
  statusFilter: "all",
  page: 1,
  pageSize: 12,
};

export function useProductBundles(query: ProductBundlesQuery = DEFAULT_BUNDLES_QUERY) {
  const { t } = useTranslation("owner");
  const { searchTerm, statusFilter, page, pageSize } = query;
  const [offers, setOffers] = useState<OfferRow[]>([]);
  const [offerSummary, setOfferSummary] = useState<OfferSummary | null>(null);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  // Server-search results for the dialog picker; null means "use the initial
  // catalog page" (an empty array is a real no-results answer).
  const [pickerProducts, setPickerProducts] = useState<CatalogProduct[] | null>(null);
  const pickerSearchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Server-search results for the dialog's service list; null = initial page.
  const [serviceOptions, setServiceOptions] = useState<CatalogService[] | null>(null);
  const serviceSearchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [services, setServices] = useState<CatalogService[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [debouncedSearch, setDebouncedSearch] = useState(searchTerm);
  const hasLoadedRef = useRef(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [editingId, setEditingId] = useState<number | string | null>(null);
  const [togglingId, setTogglingId] = useState<number | null>(null);
  const [restoringId, setRestoringId] = useState<number | null>(null);

  /**
   * The parts of an offer this page owns.
   *
   * It used to be reachable from two places: here (products, image, publish)
   * and the catalog's offers tab (services, date window). Both wrote the same
   * `offers` row, so an offer made in one place silently lost the other's
   * fields. This is now the one page, so it carries all of them.
   */
  const emptyForm = (): BundleFormData => ({
    name: "",
    name_ar: "",
    description_ar: "",
    offer_price: "",
    image_url: "",
    is_active: true,
    is_public: true,
    version: null,
    products: [],
    serviceIds: [],
    startDate: "",
    endDate: "",
  });

  const [formData, setFormData] = useState<BundleFormData>(emptyForm());

  useEffect(() => {
    const id = setTimeout(() => setDebouncedSearch(searchTerm), 300);
    return () => clearTimeout(id);
  }, [searchTerm]);

  /**
   * One server page of offers for the current search/status/page.
   * The list endpoint owns filtering and pagination; the client no longer
   * downloads up to 1,000 bundles to slice them in the browser.
   */
  const fetchOffers = useCallback(async () => {
    const isFirstLoad = !hasLoadedRef.current;
    if (isFirstLoad) setLoading(true);
    else setRefreshing(true);
    try {
      const isArchived = statusFilter === "archived";
      const [offersRes, summaryRes] = await Promise.all([
        api.get("/offers", {
          params: {
            page,
            page_size: pageSize,
            q: debouncedSearch.trim() || undefined,
            status:
              isArchived || statusFilter === "all" ? undefined : statusFilter,
            archived_only: isArchived || undefined,
            include_archived: isArchived || undefined,
          },
        }),
        // Stats are a server aggregate over the whole catalogue.
        api.get("/offers/summary").catch(() => null),
      ]);
      const offerRows: OfferRow[] = Array.isArray(offersRes.data)
        ? offersRes.data
        : offersRes.data?.items ?? [];
      const headerTotal = Number(offersRes.headers?.["x-total-count"]);
      const nextTotal = Number.isFinite(headerTotal) ? headerTotal : offerRows.length;
      setOffers(offerRows);
      setTotal(nextTotal);
      setTotalPages(Math.max(1, Math.ceil(nextTotal / pageSize)));
      if (summaryRes?.data) setOfferSummary(summaryRes.data as OfferSummary);
    } catch (err) {
      toast.error(getErrMsg(err, t("productBundles.toastLoadFailed")));
    } finally {
      hasLoadedRef.current = true;
      setLoading(false);
      setRefreshing(false);
    }
  }, [debouncedSearch, page, pageSize, statusFilter, t]);

  /** Products/services feeding the create/edit dialog picker. */
  const fetchCatalog = useCallback(async () => {
    try {
      const [productsRes, servicesRes] = await Promise.all([
        // The picker searches the server as the user types; the initial
        // page only needs the first 100 rows, not the whole catalogue.
        api.get("/products", { params: { limit: 100, is_archived: false } }),
        api.get("/services", { params: { limit: 100 } }),
      ]);
      const productRows: CatalogProduct[] =
        productsRes.data?.items || productsRes.data || [];
      const serviceRows: CatalogService[] =
        servicesRes.data?.items || servicesRes.data || [];
      // An archived product is not on the shelf, so it cannot be bundled.
      setProducts(productRows.filter((product) => !product.is_archived));
      setPickerProducts(null);
      setServices(serviceRows);
    } catch (err) {
      toast.error(getErrMsg(err, t("productBundles.toastLoadFailed")));
    }
  }, [t]);

  const fetchPickerProducts = useCallback(
    async (query: string) => {
      try {
        const res = await api.get("/products", {
          params: {
            q: query.trim() || undefined,
            is_archived: false,
            limit: 100,
            sort: "name",
          },
        });
        const rows: CatalogProduct[] = res.data?.items || res.data || [];
        setPickerProducts(rows.filter((product) => !product.is_archived));
      } catch (err) {
        toast.error(getErrMsg(err, t("productBundles.toastLoadFailed")));
      }
    },
    [t],
  );

  const fetchServiceOptions = useCallback(
    async (query: string) => {
      try {
        const res = await api.get("/services", {
          params: {
            q: query.trim() || undefined,
            limit: 100,
            sort: "name",
          },
        });
        const rows: CatalogService[] = res.data?.items || res.data || [];
        setServiceOptions(rows);
      } catch (err) {
        toast.error(getErrMsg(err, t("productBundles.toastLoadFailed")));
      }
    },
    [t],
  );

  const handleServiceSearch = useCallback(
    (query: string) => {
      if (serviceSearchTimerRef.current) clearTimeout(serviceSearchTimerRef.current);
      serviceSearchTimerRef.current = setTimeout(() => {
        void fetchServiceOptions(query);
      }, 300);
    },
    [fetchServiceOptions],
  );

  const handlePickerSearch = useCallback(
    (query: string) => {
      if (pickerSearchTimerRef.current) clearTimeout(pickerSearchTimerRef.current);
      pickerSearchTimerRef.current = setTimeout(() => {
        void fetchPickerProducts(query);
      }, 300);
    },
    [fetchPickerProducts],
  );

  const fetchData = useCallback(async () => {
    await Promise.all([fetchOffers(), fetchCatalog()]);
  }, [fetchOffers, fetchCatalog]);

  useEffect(() => {
    void fetchCatalog();
  }, [fetchCatalog]);

  useEffect(() => {
    void fetchOffers();
  }, [fetchOffers]);

  const openCreate = () => {
    setEditingId(null);
    setFormData(emptyForm());
    setIsModalOpen(true);
  };

  const openEdit = (offer: OfferRow) => {
    setEditingId(offer.id);
    setFormData({
      ...emptyForm(),
      name: offer.name || "",
      name_ar: offer.name_ar || "",
      description_ar: offer.description_ar || "",
      offer_price: offer.offer_price != null ? String(offer.offer_price) : "",
      image_url: offer.image_url || "",
      is_active: offer.is_active ?? true,
      is_public: offer.is_public ?? true,
      version: offer.version ?? null,
      startDate: offer.start_date ? String(offer.start_date).slice(0, 10) : "",
      endDate: offer.end_date ? String(offer.end_date).slice(0, 10) : "",
      // `services` arrives as the serialized read shape; `service_ids` is the
      // write shape. Read whichever the API returned.
      serviceIds: (offer.services || []).map((s) => s.id),
      products: (offer.offer_products || []).map((op) => ({
        product_id: op.product_id,
        name: op.product_name || "",
        quantity: Number(op.quantity ?? 1),
        price: op.product_price ?? 0,
      })),
    });
    // Keep already-selected services visible even when they fall outside
    // the picker's first server page.
    const selectedServices = (
      (offer.services || []) as Array<{ id: number | string; name?: string }>
    ).map((s) => ({ id: s.id, name: s.name }));
    if (selectedServices.length > 0) {
      setServiceOptions((prev) => {
        const base = prev ?? services;
        const selectedIds = new Set(selectedServices.map((s) => String(s.id)));
        return [
          ...selectedServices,
          ...base.filter((s) => !selectedIds.has(String(s.id))),
        ];
      });
    }
    setIsModalOpen(true);
  };

  const openDuplicate = (offer: OfferRow) => {
    setEditingId(null);
    const baseName = String(offer.name_ar || offer.name || "").trim();
    const dupName = baseName
      ? `${baseName} - ${t("productBundles.copySuffix")}`
      : t("productBundles.copyFallback");
    setFormData({
      ...emptyForm(),
      name: dupName,
      name_ar: dupName,
      description_ar: offer.description_ar || "",
      offer_price: offer.offer_price != null ? String(offer.offer_price) : "",
      image_url: offer.image_url || "",
      is_active: false,
      is_public: false,
      startDate: offer.start_date ? String(offer.start_date).slice(0, 10) : "",
      endDate: offer.end_date ? String(offer.end_date).slice(0, 10) : "",
      serviceIds: (offer.services || []).map((s) => s.id),
      products: (offer.offer_products || []).map((op) => ({
        product_id: op.product_id,
        name: op.product_name || "",
        quantity: Number(op.quantity ?? 1),
        price: op.product_price ?? 0,
      })),
    });
    setIsModalOpen(true);
    toast.success(t("productBundles.toastDuplicateReady"));
  };

  /** Include or drop a service from the offer. */
  const handleToggleService = (serviceId: number | string) => {
    setFormData((prev) => ({
      ...prev,
      serviceIds: prev.serviceIds.includes(serviceId)
        ? prev.serviceIds.filter((id: number | string) => id !== serviceId)
        : [...prev.serviceIds, serviceId],
    }));
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    try {
      setUploading(true);
      const res = await api.post("/offers/upload-image", fd, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      setFormData((prev) => ({ ...prev, image_url: res.data.url }));
      toast.success(t("productBundles.toastImageUploaded"));
    } catch (err) {
      toast.error(getErrMsg(err, t("productBundles.toastImageUploadFailed")));
    } finally {
      setUploading(false);
      // reset input to allow re-upload of same file
      e.target.value = "";
    }
  };

  const handleAddProductToBundle = (product: CatalogProduct) => {
    if (formData.products.find((p) => p.product_id === product.id))
      return toast.error(t("productBundles.toastProductAlreadyAdded"));
    setFormData((prev) => ({
      ...prev,
      products: [
        ...prev.products,
        {
          product_id: product.id,
          name: product.name,
          quantity: 1,
          price: product.sell_price ?? 0,
        },
      ],
    }));
  };

  const handleRemoveProduct = (id: number | string) => {
    setFormData((prev) => ({
      ...prev,
      products: prev.products.filter((p) => p.product_id !== id),
    }));
  };

  const totalPrice = useMemo(() => {
    return formData.products.reduce(
      (sum: number, p: BundleProductLine) => sum + Number(p.price || 0) * Number(p.quantity || 1),
      0,
    );
  }, [formData.products]);

  const handleSave = async () => {
    if (!String(formData.name_ar || "").trim()) return toast.error(t("productBundles.toastNameRequired"));
    if (formData.offer_price === "" || formData.offer_price == null) return toast.error(t("productBundles.toastPriceRequired"));

    // An offer is a discount on *something*. Products and services are the two
    // things it can cover, so it needs at least one of them — a bundle with
    // neither has nothing to discount.
    if (formData.products.length === 0 && formData.serviceIds.length === 0) {
      return toast.error(t("productBundles.toastContentRequired"));
    }

    // The date window only means anything when both ends are set.
    if (formData.startDate && formData.endDate && formData.endDate < formData.startDate) {
      return toast.error(t("productBundles.toastInvalidDateRange"));
    }

    const offerPriceNum = Number(formData.offer_price);
    if (Number.isNaN(offerPriceNum) || offerPriceNum <= 0) return toast.error(t("productBundles.toastInvalidPrice"));
    // The discount only makes sense against products, which is what
    // `totalPrice` sums. An offer of services only has no product total to
    // compare against, so that check is skipped.
    if (formData.products.length > 0 && totalPrice > 0 && offerPriceNum > totalPrice) return toast.error(t("productBundles.toastPriceExceedsTotal", { total: formatCurrency(totalPrice) }));

    try {
      setSaving(true);
      const payload = {
        ...formData,
        name: formData.name_ar,
        original_price: totalPrice,
        offer_price: offerPriceNum,
        start_date: formData.startDate || null,
        end_date: formData.endDate || null,
        // The backend reads `service_ids`; `serviceIds` is the pydantic alias,
        // so either spelling is accepted — send the field name to be explicit.
        service_ids: formData.serviceIds,
      };

      if (editingId) {
        await api.put(`/offers/${editingId}`, payload);
        toast.success(t("productBundles.toastUpdated"));
      } else {
        await api.post("/offers", payload);
        toast.success(t("productBundles.toastCreated"));
      }

      setIsModalOpen(false);
      void fetchOffers();
    } catch (err) {
      toast.error(getErrMsg(err, t("productBundles.toastSaveFailed")));
    } finally {
      setSaving(false);
    }
  };

  /** Archive (not hard-delete) a bundle; the row stays restorable. */
  const handleDeleteOffer = async (id: number | string) => {
    try {
      const version = offers.find((o) => String(o.id) === String(id))?.version;
      await api.delete(`/offers/${id}`, { params: { version: version ?? undefined } });
      toast.success(t("productBundles.toastArchived"));
      void fetchOffers();
    } catch (err) {
      toast.error(getErrMsg(err, t("productBundles.toastArchiveFailed")));
      throw err;
    }
  };

  const handleRestoreOffer = async (id: number) => {
    try {
      setRestoringId(id);
      const version = offers.find((o) => String(o.id) === String(id))?.version;
      await api.post(`/offers/${id}/restore`, null, {
        params: { version: version ?? undefined },
      });
      toast.success(t("productBundles.toastRestored"));
      void fetchOffers();
    } catch (err) {
      toast.error(getErrMsg(err, t("productBundles.toastRestoreFailed")));
    } finally {
      setRestoringId(null);
    }
  };

  const handleToggleActive = async (id: number) => {
    try {
      setTogglingId(id);
      const version = offers.find((o) => String(o.id) === String(id))?.version;
      await api.patch(`/offers/${id}/toggle-active`, null, {
        params: { version: version ?? undefined },
      });
      // optimistic locally else refetch
      setOffers((prev) =>
        prev.map((o) =>
          o.id === id
            ? { ...o, is_active: !o.is_active, version: (o.version ?? 1) + 1 }
            : o,
        ),
      );
      toast.success(t("productBundles.toastStatusUpdated"));
    } catch (err) {
      toast.error(getErrMsg(err, t("productBundles.toastStatusUpdateFailed")));
    } finally {
      setTogglingId(null);
    }
  };

  const availableServices = serviceOptions ?? services;

  const availableProducts = useMemo(() => {
    const source = pickerProducts ?? products;
    return source.filter(
      (p) => !formData.products.find((x) => x.product_id === p.id),
    );
  }, [pickerProducts, products, formData.products]);

  return {
    offers,
    offerSummary,
    total,
    totalPages,
    pageSize,
    products,
    services: availableServices,
    loading,
    refreshing,
    isModalOpen,
    setIsModalOpen,
    saving,
    uploading,
    editingId,
    formData,
    setFormData,
    totalPrice,
    availableProducts,
    togglingId,
    restoringId,
    openCreate,
    openEdit,
    openDuplicate,
    handleImageUpload,
    handleAddProductToBundle,
    handleRemoveProduct,
    handleToggleService,
    handleSave,
    handleDeleteOffer,
    handleRestoreOffer,
    handleToggleActive,
    handlePickerSearch,
    handleServiceSearch,
    fetchData,
    fetchOffers,
  };
}

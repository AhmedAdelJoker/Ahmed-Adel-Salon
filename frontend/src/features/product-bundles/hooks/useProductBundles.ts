import { useCallback, useEffect, useMemo, useState } from "react";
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
  start_date?: string | null;
  end_date?: string | null;
  services?: Array<{ id: number | string }>;
  offer_products?: OfferProductRow[];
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

export function useProductBundles() {
  const { t } = useTranslation("owner");
  const [offers, setOffers] = useState<OfferRow[]>([]);
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [services, setServices] = useState<CatalogService[]>([]);
  const [loading, setLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [editingId, setEditingId] = useState<number | string | null>(null);
  const [togglingId, setTogglingId] = useState<number | null>(null);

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
    products: [],
    serviceIds: [],
    startDate: "",
    endDate: "",
  });

  const [formData, setFormData] = useState<BundleFormData>(emptyForm());

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      // All three lists default to limit=100 on the server; without an
      // explicit ceiling the picker silently stopped at the first hundred
      // products (and the stat cards averaged only the first hundred offers).
      const listParams = { params: { limit: 1000 } };
      const [offersRes, productsRes, servicesRes] = await Promise.all([
        api.get("/offers", listParams),
        api.get("/products", listParams),
        api.get("/services", listParams),
      ]);
      // The offers endpoint answers with a plain list today; keep the
      // paginated shape readable too so a future server change cannot turn
      // `offers.filter` into a crash.
      const offerRows = Array.isArray(offersRes.data)
        ? offersRes.data
        : offersRes.data?.items ?? [];
      const productRows: CatalogProduct[] =
        productsRes.data?.items || productsRes.data || [];
      const serviceRows: CatalogService[] =
        servicesRes.data?.items || servicesRes.data || [];
      setOffers(offerRows);
      // An archived product is not on the shelf, so it cannot be bundled.
      setProducts(productRows.filter((product) => !product.is_archived));
      setServices(serviceRows);
    } catch (err) {
      toast.error(getErrMsg(err, t("productBundles.toastLoadFailed")));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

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
      fetchData();
    } catch (err) {
      toast.error(getErrMsg(err, t("productBundles.toastSaveFailed")));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteOffer = async (id: number | string) => {
    try {
      await api.delete(`/offers/${id}`);
      toast.success(t("productBundles.toastDeleted"));
      fetchData();
    } catch (err) {
      toast.error(getErrMsg(err, t("productBundles.toastDeleteFailed")));
      throw err;
    }
  };

  const handleToggleActive = async (id: number) => {
    try {
      setTogglingId(id);
      await api.patch(`/offers/${id}/toggle-active`);
      // optimistic locally else refetch
      setOffers((prev) => prev.map((o) => (o.id === id ? { ...o, is_active: !o.is_active } : o)));
      toast.success(t("productBundles.toastStatusUpdated"));
    } catch (err) {
      toast.error(getErrMsg(err, t("productBundles.toastStatusUpdateFailed")));
    } finally {
      setTogglingId(null);
    }
  };

  const availableProducts = useMemo(() => {
    return products.filter(
      (p) => !formData.products.find((x) => x.product_id === p.id),
    );
  }, [products, formData.products]);

  return {
    offers,
    products,
    services,
    loading,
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
    openCreate,
    openEdit,
    openDuplicate,
    handleImageUpload,
    handleAddProductToBundle,
    handleRemoveProduct,
    handleToggleService,
    handleSave,
    handleDeleteOffer,
    handleToggleActive,
    fetchData,
  };
}

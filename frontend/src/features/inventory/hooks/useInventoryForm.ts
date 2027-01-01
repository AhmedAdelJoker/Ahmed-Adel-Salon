import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "react-hot-toast";
import i18n from "@/i18n";
import api from "@/services/api";
import { normalizeListResponse } from "@/services/apiAdapter";
import { validateImageSize } from "@/lib/media/upload";
import {
  DEFAULT_FORM,
  DEFAULT_STOCK_FORM,
  getUnitMeta,
  normalizeUnit,
} from "@/features/inventory";
import type { InventoryLogRow, InventoryProduct } from "@/features/inventory/types";

const ft = (key: string, fallback: string) =>
  i18n.t(`owner:inventory.form.${key}`, { defaultValue: fallback });

/** How many movements one request asks for. */
const LOG_PAGE_SIZE = 200;

/** Hard stop: the modal never walks an unbounded history. */
const MAX_LOG_ROWS = 1000;

export interface ProductFormData {
  name: string;
  sku: string;
  company_name: string;
  description: string;
  sell_price: string;
  cost_price: string;
  weight: string;
  min_quantity_alert: number;
  category: string;
  unit: string;
}

export interface StockFormData {
  amount: string;
  note: string;
  create_expense: boolean;
  purchase_price: string;
  invoice_image_url: string;
  /**
   * The supplier brought a different pack than this product's — sell/store it
   * as a NEW product line instead of merging different capacities together.
   */
  newPack: boolean;
  /** New pack weight (same unit as the original product). */
  newPackWeight: string;
  /** Optional new product name; defaults to "<name> (<weight> <unit>)". */
  newPackName: string;
}

/**
 * Product create/edit form + stock/history/view modals state and actions.
 * Extracted from pages/cashier/Inventory (Phase 2 pilot).
 */
export function useInventoryForm(options: {
  fetchProducts: () => Promise<void>;
  isManagement: boolean;
}) {
  const { fetchProducts, isManagement } = options;

  const [saving, setSaving] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isStockModalOpen, setIsStockModalOpen] = useState(false);
  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] =
    useState<InventoryProduct | null>(null);
  const [formData, setFormData] = useState<ProductFormData>({ ...DEFAULT_FORM });
  const [stockFormData, setStockFormData] = useState<StockFormData>({
    ...DEFAULT_STOCK_FORM,
  });
  const [historyLogs, setHistoryLogs] = useState<InventoryLogRow[]>([]);
  const [historyTotal, setHistoryTotal] = useState<number | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [productImage, setProductImage] = useState<string | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [viewProduct, setViewProduct] = useState<InventoryProduct | null>(
    null,
  );
  const [isViewOpen, setIsViewOpen] = useState(false);
  const [showPriceAlert, setShowPriceAlert] = useState(false);
  const [newSellPrice, setNewSellPrice] = useState("");

  const fileInputRef = useRef<HTMLInputElement>(null);

  // The unit labels are translated, so they have to be re-resolved when the
  // interface language changes -- otherwise a product keeps the unit wording
  // of the language the app started in.
  const { i18n: i18nInstance } = useTranslation("owner");

  const selectedUnit = useMemo(
    () => getUnitMeta(formData.unit),
    [formData.unit, i18nInstance.language],
  );
  const stockUnit = useMemo(
    () => getUnitMeta(editingProduct?.unit),
    [editingProduct?.unit, i18nInstance.language],
  );

  function openCreate() {
    setEditingProduct(null);
    setFormData({ ...DEFAULT_FORM });
    setProductImage(null);
    setImagePreview(null);
    setIsModalOpen(true);
  }

  function openEdit(product: InventoryProduct) {
    if (Number(product.quantity) > 0 && !isManagement) {
      toast.error(ft("editBlockedOwner","لا يمكن تعديل المنتج بعد تسجيل توريد. تواصل مع المالك."));
      return;
    }
    setEditingProduct(product);
    setFormData({
      name: product.name || "",
      sku: product.sku || "",
      company_name: product.company_name || "",
      description: product.description || "",
      sell_price: product.sell_price != null ? String(product.sell_price) : "",
      cost_price: product.cost_price != null ? String(product.cost_price) : "",
      weight: product.weight != null ? String(product.weight) : "",
      min_quantity_alert: Number(product.min_quantity_alert ?? 5),
      category: product.category || "زيوت",
      unit: normalizeUnit(product.unit || "g"),
    });
    setProductImage(product.image_url || null);
    setImagePreview(product.image_url || null);
    setIsModalOpen(true);
  }

  function openStockModal(product: InventoryProduct) {
    setEditingProduct(product);
    setStockFormData({ ...DEFAULT_STOCK_FORM });
    setIsStockModalOpen(true);
  }

  function openView(product: InventoryProduct) {
    setViewProduct(product);
    setIsViewOpen(true);
  }

  /**
   * The movement history of one product.
   *
   * The endpoint answers with at most one page of rows, so the history is
   * walked page by page (up to a hard cap) instead of showing the first 100
   * movements as if they were all of them. Whatever is still left over is
   * reported to the user by the modal -- a truncated history that looks
   * complete is how an audit trail lies.
   */
  async function openHistory(product: InventoryProduct) {
    setEditingProduct(product);
    setHistoryLoading(true);
    setHistoryTotal(null);
    setIsHistoryModalOpen(true);
    try {
      const collected: InventoryLogRow[] = [];
      let total = 0;
      let page = 1;
      while (page <= Math.ceil(MAX_LOG_ROWS / LOG_PAGE_SIZE)) {
        const res = await api.get(`/products/${product.id}/logs`, {
          params: { page, page_size: LOG_PAGE_SIZE },
        });
        const { items, total: serverTotal } = normalizeListResponse(res);
        const rows = Array.isArray(items) ? items : [];
        total = Number(serverTotal ?? rows.length);
        collected.push(...rows);
        if (!rows.length || collected.length >= total) break;
        page += 1;
      }
      setHistoryLogs(collected);
      setHistoryTotal(total);
    } catch (err) {
      toast.error(ft("historyLoadFailed","فشل تحميل سجل الحركات"));
    } finally {
      setHistoryLoading(false);
    }
  }

  async function handleImageUpload(file: File | null | undefined) {
    if (!file || !validateImageSize(file)) return;
    try {
      setUploading(true);
      const payload = new FormData();
      payload.append("file", file);
      const res = await api.post("/products/upload-image", payload, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      const url = res.data?.url;
      if (url) {
        setProductImage(url);
        setImagePreview(url);
        toast.success(ft("imageUploaded","تم رفع الصورة بنجاح"));
      }
    } catch (err) {
      toast.error(ft("imageUploadFailed","فشل رفع الصورة"));
    } finally {
      setUploading(false);
    }
  }

  async function handleSave() {
    if (!formData.name.trim()) return toast.error(ft("nameRequired","اسم الصنف مطلوب"));
    const payload = {
      ...formData,
      sell_price: Number(formData.sell_price || 0),
      cost_price: Number(formData.cost_price || 0),
      weight: formData.weight ? Number(formData.weight) : null,
      min_quantity_alert: Number(formData.min_quantity_alert || 0),
      unit: normalizeUnit(formData.unit || "g"),
      image_url: productImage || null,
      // Optimistic lock: the version this screen read (undefined on create).
      version: editingProduct?.version ?? undefined,
    };
    try {
      setSaving(true);
      if (editingProduct?.id) {
        await api.put(`/products/${editingProduct.id}`, payload);
        toast.success(ft("productUpdated","تم تحديث المنتج"));
      } else {
        await api.post("/products", payload);
        toast.success(ft("productCreated","تم إدراج الصنف بنجاح."));
      }
      setIsModalOpen(false);
      await fetchProducts();
    } catch (error) {
      const apiErr = error as { response?: { data?: { detail?: unknown } } };
      toast.error((apiErr?.response?.data?.detail as string) || ft("saveFailed","تعذر حفظ بيانات المنتج"));
    } finally {
      setSaving(false);
    }
  }

  const handleAddStock = async () => {
    if (!stockFormData.amount || Number(stockFormData.amount) <= 0)
      return toast.error(ft("amountRequired","الكمية مطلوبة"));
    if (
      stockFormData.create_expense &&
      (!stockFormData.purchase_price ||
        Number(stockFormData.purchase_price) <= 0)
    )
      return toast.error(ft("purchasePriceRequired","يجب إدخال سعر الشراء"));
    if (
      stockFormData.newPack &&
      (!stockFormData.newPackWeight || Number(stockFormData.newPackWeight) <= 0)
    )
      return toast.error(ft("newPackWeightRequired","وزن العبوة الجديدة مطلوب"));
    try {
      setSaving(true);
      let targetId = editingProduct?.id;
      let targetVersion = editingProduct?.version ?? undefined;
      if (stockFormData.newPack) {
        // Supplier brought a different pack — register a NEW product line
        // with the new pack weight instead of merging unlike capacities.
        const newWeight = Number(stockFormData.newPackWeight);
        const unit = normalizeUnit(editingProduct?.unit || "g");
        const unitMeta = getUnitMeta(unit);
        const baseName = String(editingProduct?.name || "منتج").trim();
        const trimmedCustom = stockFormData.newPackName?.trim();
        const newName = trimmedCustom || `${baseName} (${newWeight} ${unitMeta.shortLabel || unit})`;
        const createRes = await api.post("/products", {
          name: newName,
          sell_price: Number(editingProduct?.sell_price || 0),
          cost_price: Number(stockFormData.purchase_price || editingProduct?.cost_price || 0),
          weight: newWeight,
          min_quantity_alert: Number(editingProduct?.min_quantity_alert ?? 5),
          category: editingProduct?.category ?? null,
          unit,
          image_url: null,
        });
        const newProduct = createRes.data;
        targetId = newProduct?.id ?? newProduct?.product?.id;
        targetVersion = newProduct?.version ?? undefined;
        if (!targetId) throw new Error("إنشاء المنتج الجديد فشل");
        toast.success(ft("newPackCreated","تم إنشاء بند جديد للعبوة الجديدة"));
      }
      const res = await api.post(`/products/${targetId}/add-stock`, {
        amount: Number(stockFormData.amount),
        note: stockFormData.note,
        // The backend rejects create_expense=true from non-management roles —
        // strip it client-side so their flow can never 403.
        create_expense: isManagement ? stockFormData.create_expense : false,
        purchase_price: stockFormData.purchase_price
          ? Number(stockFormData.purchase_price)
          : null,
        invoice_image_url: stockFormData.invoice_image_url,
        version: targetVersion,
      });
      const updatedProduct = res.data;
      const oldCost = Number(editingProduct?.cost_price || 0);
      const newCost = Number(updatedProduct.cost_price || 0);
      if (newCost !== oldCost && oldCost > 0) {
        setShowPriceAlert(true);
        setNewSellPrice(updatedProduct.sell_price || "");
        toast.success(ft("stockAddedPriceChanged","تم التوريد وتحديث سعر الشراء"));
      } else {
        toast.success(ft("stockAdded","تمت إضافة الكمية"));
        setIsStockModalOpen(false);
      }
      await fetchProducts();
    } catch (error) {
      const apiErr = error as { response?: { data?: { detail?: unknown } } };
      toast.error((apiErr?.response?.data?.detail as string) || ft("stockFailed","فشل تحديث المخزون"));
    } finally {
      setSaving(false);
    }
  };

  /**
   * Write the sell price the owner typed.
   *
   * The value that gets saved is the value that was entered. An empty field is
   * NOT a zero: `Number("")` is `0`, and sending that wiped the sell price of
   * the product the moment "update price" was clicked. A blank or broken
   * field is refused instead, and the product keeps the price it had.
   */
  const handleUpdateSellPrice = async () => {
    const productId = Number(editingProduct?.id);
    const entered = String(newSellPrice ?? "").trim();
    const parsed = Number(entered);
    if (!entered || !Number.isFinite(parsed) || parsed < 0) {
      toast.error(ft("sellPriceInvalid","أدخل سعر بيع صحيح"));
      return;
    }
    if (!productId) {
      toast.error(ft("sellPriceFailed","فشل تحديث سعر البيع"));
      return;
    }
    try {
      setSaving(true);
      await api.patch(`/products/${productId}/update-prices`, null, {
        params: { sell_price: parsed, version: editingProduct?.version ?? undefined },
      });
      toast.success(ft("sellPriceUpdated","تم تحديث سعر البيع"));
      setShowPriceAlert(false);
      setIsStockModalOpen(false);
      await fetchProducts();
    } catch (err) {
      toast.error(ft("sellPriceFailed","فشل تحديث سعر البيع"));
    } finally {
      setSaving(false);
    }
  };

  return {
    saving,
    isModalOpen,
    setIsModalOpen,
    isStockModalOpen,
    setIsStockModalOpen,
    isHistoryModalOpen,
    setIsHistoryModalOpen,
    editingProduct,
    formData,
    setFormData,
    stockFormData,
    setStockFormData,
    historyLogs,
    historyTotal,
    historyLoading,
    uploading,
    productImage,
    setProductImage,
    imagePreview,
    setImagePreview,
    viewProduct,
    isViewOpen,
    setIsViewOpen,
    showPriceAlert,
    setShowPriceAlert,
    newSellPrice,
    setNewSellPrice,
    selectedUnit,
    stockUnit,
    fileInputRef,
    openCreate,
    openEdit,
    openStockModal,
    openView,
    openHistory,
    handleImageUpload,
    handleSave,
    handleAddStock,
    handleUpdateSellPrice,
  };
}

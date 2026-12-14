import { FileText, Image as ImageIcon, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useTranslation } from "react-i18next";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/core/utils";
import { useExpenseReceipt } from "@/features/expenses/hooks/useExpenseReceipt";
import {
  CATEGORY_CODES,
  PAYMENT_METHODS,
  categoryLabel,
  paymentMethodLabel,
} from "@/features/expenses";
import type { ExpenseFormData } from "@/types/expenses";
import { currencyLabel } from "@/lib/core/currency";

export interface ExpenseFormErrors {
  title?: string;
  amount?: string;
  category?: string;
  recipient_name?: string;
}

interface ExpenseFormSectionsProps {
  formData: ExpenseFormData;
  setFormData: React.Dispatch<React.SetStateAction<ExpenseFormData>>;
  errors?: ExpenseFormErrors;
  isEditing: boolean;
  canEdit: boolean;
  canEditPrivateNotes: boolean;
  uploading: boolean;
  invoiceInputRef: React.MutableRefObject<HTMLInputElement | null>;
  onInvoiceUpload: (e: React.ChangeEvent<HTMLInputElement>) => Promise<void>;
}

export function ExpenseFormSections({
  formData,
  setFormData,
  errors,
  isEditing,
  canEdit,
  canEditPrivateNotes,
  uploading,
  invoiceInputRef,
  onInvoiceUpload,
}: ExpenseFormSectionsProps) {
  const { t } = useTranslation("owner");
  const receiptRequired = ["rent", "purchases", "إيجار", "مشتريات"].includes(formData.category);
  const readOnlyForVisitor = isEditing && !canEdit;
  const invoiceSource = formData.invoice_image_url || "";
  const invoiceIsPdf = /\.pdf(?:[?#]|$)/i.test(invoiceSource);
  const { href: invoiceUrl } = useExpenseReceipt(invoiceIsPdf ? undefined : invoiceSource || undefined);

  return (
    <>
      {/* Section 1: Basic */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <div className="flex h-6 w-6 items-center justify-center rounded-lg border border-accent/25 bg-accent/10 text-[12px] font-black text-content-accent">
            1
          </div>
          <span className="text-[11px] font-black text-content-secondary">
            {t("expenses.sectionBasic")}
          </span>
        </div>
        <div className="space-y-1.5">
          <label
            htmlFor="expense-title"
            className="text-[12px] font-black text-content-secondary"
          >
            {t("expenses.fieldTitle")}
          </label>
          <Input
            id="expense-title"
            value={formData.title}
            onChange={(e) =>
              setFormData({ ...formData, title: e.target.value })
            }
            disabled={readOnlyForVisitor}
            className={cn("h-11 rounded-xl bg-sunken border-line font-bold", errors?.title && "border-danger/60 focus:border-danger")}
            placeholder={t("expenses.fieldTitlePlaceholder")}
            aria-invalid={Boolean(errors?.title)}
            aria-describedby={errors?.title ? "expense-title-error" : undefined}
          />
          {errors?.title ? (
            <p id="expense-title-error" role="alert" className="text-[12px] font-bold text-danger">
              {errors.title}
            </p>
          ) : null}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label
              htmlFor="expense-category"
              className="text-[12px] font-black text-content-secondary"
            >
              {t("expenses.fieldCategory")}
            </label>
            <Select
              disabled={readOnlyForVisitor}
              value={formData.category}
              onValueChange={(v) => setFormData({ ...formData, category: v })}
            >
              <SelectTrigger
                id="expense-category"
                className="h-11 rounded-xl bg-sunken border-line font-black"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="rounded-xl">
                {CATEGORY_CODES.map((c) => (
                  <SelectItem key={c} value={c} className="font-bold">
                    {categoryLabel(t, c)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <label
              htmlFor="expense-amount"
              className="text-[12px] font-black text-content-secondary"
            >
              {t("expenses.fieldAmount")}
            </label>
            <div className="relative">
              <Input
                id="expense-amount"
                type="number"
                min="0"
                step="0.01"
                value={formData.amount}
                onChange={(e) =>
                  setFormData({ ...formData, amount: e.target.value })
                }
                disabled={readOnlyForVisitor}
                className={cn("h-11 rounded-xl bg-sunken border-line font-black pe-4 ps-12", errors?.amount && "border-danger/60 focus:border-danger")}
                placeholder="0.00"
                aria-invalid={Boolean(errors?.amount)}
                aria-describedby={errors?.amount ? "expense-amount-error" : undefined}
              />
              <span className="absolute start-3 top-1/2 -translate-y-1/2 text-[12px] font-black text-content-secondary">
                {currencyLabel()}
              </span>
            </div>
            {errors?.amount ? (
              <p id="expense-amount-error" role="alert" className="text-[12px] font-bold text-danger">
                {errors.amount}
              </p>
            ) : null}
          </div>
        </div>
        <div className="space-y-1.5">
          <label
            htmlFor="expense-recipient"
            className="text-[12px] font-black text-content-secondary"
          >
            {t("expenses.fieldRecipient")}{" "}
            {receiptRequired && <span className="text-danger">*</span>}
          </label>
          <Input
            id="expense-recipient"
            value={formData.recipient_name}
            onChange={(e) =>
              setFormData({ ...formData, recipient_name: e.target.value })
            }
            disabled={readOnlyForVisitor}
            className={cn(
              "h-11 rounded-xl bg-sunken border-line font-bold",
              receiptRequired &&
                !formData.recipient_name?.trim() &&
                "border-danger/40 focus:border-danger",
            )}
            placeholder={
              receiptRequired
                ? t("expenses.recipientPlaceholderRequired")
                : t("expenses.recipientPlaceholderOptional")
            }
            aria-invalid={Boolean(errors?.recipient_name) || (receiptRequired && !formData.recipient_name?.trim())}
            aria-describedby={
              errors?.recipient_name || (receiptRequired && !formData.recipient_name?.trim())
                ? "expense-recipient-error"
                : undefined
            }
          />
          {errors?.recipient_name || (receiptRequired && !formData.recipient_name?.trim()) ? (
            <p id="expense-recipient-error" role="alert" className="text-[12px] font-bold text-danger">
              {errors?.recipient_name ?? t("expenses.recipientRequiredHint")}
            </p>
          ) : null}
        </div>
      </div>

      {/* Section 2: Payment */}
      <div className="space-y-3 pt-3 border-t border-line/40">
        <div className="flex items-center gap-2">
          <div className="flex h-6 w-6 items-center justify-center rounded-lg border border-info-line bg-info-soft text-[12px] font-black text-info-content">
            2
          </div>
          <span className="text-[11px] font-black text-content-secondary">
            {t("expenses.sectionPayment")}
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label
              htmlFor="expense-payment"
              className="text-[12px] font-black text-content-secondary"
            >
              {t("expenses.fieldPaymentMethod")}
            </label>
            <Select
              disabled={readOnlyForVisitor}
              value={formData.payment_method}
              onValueChange={(v) =>
                setFormData({ ...formData, payment_method: v })
              }
            >
              <SelectTrigger
                id="expense-payment"
                className="h-11 rounded-xl bg-sunken border-line font-black"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="rounded-xl">
                {PAYMENT_METHODS.map((m) => (
                  <SelectItem
                    key={m.value}
                    value={m.value}
                    className="font-bold"
                  >
                    {paymentMethodLabel(t, m.value)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <label
              htmlFor="expense-date"
              className="text-[12px] font-black text-content-secondary"
            >
              {t("expenses.fieldExpenseDate")}
            </label>
            <Input
              id="expense-date"
              type="date"
              value={formData.expense_date}
              onChange={(e) =>
                setFormData({ ...formData, expense_date: e.target.value })
              }
              disabled={readOnlyForVisitor}
              className="h-11 rounded-xl bg-sunken border-line font-bold"
            />
          </div>
        </div>
        <div className="space-y-1.5">
          <label
            htmlFor="expense-description"
            className="text-[12px] font-black text-content-secondary"
          >
            {t("expenses.fieldDescription")}
          </label>
          <textarea
            id="expense-description"
            value={formData.description}
            onChange={(e) =>
              setFormData({ ...formData, description: e.target.value })
            }
            disabled={readOnlyForVisitor}
            className="w-full min-h-[72px] rounded-xl border border-line bg-sunken p-3 text-sm font-bold resize-none focus:border-accent focus:ring-0 outline-none"
            placeholder={t("expenses.descPlaceholder")}
          />
        </div>
      </div>

      {/* Section 3: Linking + Internal */}
      <div className="space-y-3 pt-3 border-t border-line/40">
        <div className="flex items-center gap-2">
          <div className="flex h-6 w-6 items-center justify-center rounded-lg border border-warning-line bg-warning-soft text-[12px] font-black text-warning-content">
            3
          </div>
          <span className="text-[11px] font-black text-content-secondary">
            {t("expenses.sectionLinking")}
          </span>
          <Badge
            variant="outline"
            className="me-auto rounded-full text-[11px] font-black"
          >
            {t("expenses.optionalBadge")}
          </Badge>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label
              htmlFor="expense-reference-type"
              className="text-[12px] font-black text-content-secondary"
            >
              {t("expenses.fieldReferenceType")}
            </label>
            <Select
              disabled={readOnlyForVisitor || isEditing}
              value={formData.reference_type || "none"}
              onValueChange={(v) =>
                setFormData({
                  ...formData,
                  reference_type: v === "none" ? "" : v,
                  reference_id: v === "none" ? "" : formData.reference_id,
                })
              }
            >
              <SelectTrigger
                id="expense-reference-type"
                className="h-11 rounded-xl bg-sunken border-line font-black"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="rounded-xl">
                <SelectItem value="none">
                  {t("expenses.referenceNone")}
                </SelectItem>
                <SelectItem value="payroll">
                  {t("expenses.referencePayroll")}
                </SelectItem>
                <SelectItem value="invoice">
                  {t("expenses.referenceInvoice")}
                </SelectItem>
                <SelectItem value="product">
                  {t("expenses.referenceProduct")}
                </SelectItem>
                <SelectItem value="booking">
                  {t("expenses.referenceBooking")}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <label
              htmlFor="expense-reference-id"
              className="text-[12px] font-black text-content-secondary"
            >
              {t("expenses.fieldReferenceId")}
            </label>
            <Input
              id="expense-reference-id"
              inputMode="numeric"
              value={formData.reference_id}
              onChange={(e) =>
                setFormData({ ...formData, reference_id: e.target.value })
              }
              disabled={readOnlyForVisitor || isEditing || !formData.reference_type}
              className="h-11 rounded-xl bg-sunken border-line font-bold"
              placeholder={
                !formData.reference_type
                  ? t("expenses.referencePickTypeFirst")
                  : t("expenses.referencePlaceholder")
              }
            />
          </div>
        </div>
        {isEditing && (
          <p className="text-[12px] font-bold text-content-tertiary">{t("expenses.referenceLockedOnEdit")}</p>
        )}
        {canEditPrivateNotes && (
          <div className="space-y-1.5">
            <label
              htmlFor="expense-internal-notes"
              className="text-[12px] font-black text-content-secondary"
            >
              {t("expenses.fieldInternalNotes")}
            </label>
            <textarea
              id="expense-internal-notes"
              value={formData.internal_notes}
              onChange={(e) =>
                setFormData({ ...formData, internal_notes: e.target.value })
              }
              disabled={readOnlyForVisitor}
              className="w-full min-h-[64px] rounded-xl border border-warning/30 bg-warning-soft/50 p-3 text-sm font-bold resize-none focus:border-warning/60 outline-none"
              placeholder={t("expenses.internalNotesPlaceholder")}
            />
          </div>
        )}
      </div>

      <div className="space-y-1.5">
        <label
          htmlFor="expense-invoice-input"
          className="text-[12px] font-black text-content-secondary"
        >
          {t("expenses.fieldInvoiceImage")}
        </label>
        <input
          type="file"
          id="expense-invoice-input"
          ref={(node) => {
            invoiceInputRef.current = node;
          }}
          onChange={onInvoiceUpload}
          className="sr-only"
          accept="image/*,application/pdf,.pdf"
          disabled={readOnlyForVisitor || uploading}
        />
        <div className="flex items-center gap-3 rounded-xl border border-line bg-sunken/50 p-3">
          {formData.invoice_image_url ? (
            invoiceIsPdf ? (
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border border-danger-line bg-danger-soft text-danger-content">
                <FileText size={24} aria-hidden="true" />
              </div>
            ) : invoiceUrl ? (
              <img
                src={invoiceUrl}
                alt=""
                className="h-16 w-16 shrink-0 rounded-xl object-cover border border-line"
                onError={(event) => {
                  event.currentTarget.style.display = "none";
                }}
              />
            ) : (
              <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border border-line bg-raised">
                <ImageIcon size={20} className="text-content-secondary/40" aria-hidden="true" />
              </div>
            )
          ) : (
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border border-line bg-raised">
              <ImageIcon
                size={20}
                className="text-content-secondary/40"
                aria-hidden="true"
              />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="text-xs font-black text-content">
              {formData.invoice_image_url
                ? t("expenses.invoiceAttachedReplace")
                : t("expenses.invoiceUploadCta")}
            </p>
            <p className="mt-1 text-[12px] font-bold text-content-secondary">
              {uploading
                ? t("expenses.uploading")
                : t("expenses.invoiceUploadHint")}
            </p>
            {!readOnlyForVisitor && (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  loading={uploading}
                  onClick={() => invoiceInputRef.current?.click()}
                  className="min-h-11 rounded-xl px-3 text-[11px] font-black"
                >
                  {formData.invoice_image_url
                    ? t("expenses.invoiceReplace")
                    : t("expenses.invoiceChoose")}
                </Button>
                {formData.invoice_image_url && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-11 w-11 rounded-xl"
                    onClick={() =>
                      setFormData((previous) => ({
                        ...previous,
                        invoice_image_url: "",
                      }))
                    }
                    aria-label={t("expenses.removeInvoice")}
                  >
                    <X size={15} />
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

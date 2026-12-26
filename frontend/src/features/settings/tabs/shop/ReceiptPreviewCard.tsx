import { useTranslation } from "react-i18next";
import {
  Copy,
  ExternalLink,
  MapPin,
  Printer,
  Receipt,
  Store,
} from "lucide-react";

import SecondarySwitcher from "@/components/shared/SecondarySwitcher";
import { composeAddress } from "@/features/settings/utils";
import type { PrintSettings, ShopSettingsState } from "@/features/settings/types";

type ReceiptPreviewCardProps = {
  mode: "digital" | "thermal";
  thermalWidth: 58 | 80;
  printSettings: PrintSettings;
  shopSettings: ShopSettingsState;
  logoPreviewUrl: string | null;
  onModeChange: (mode: "digital" | "thermal", width: 58 | 80) => void;
  onPaperWidthChange: (width: 58 | 80) => void;
  onCopyContact: () => void;
};

/**
 * Live receipt preview: renders exactly what the thermal printer will print
 * from the current (unsaved) form values, so a typo is visible before saving.
 */
export function ReceiptPreviewCard({
  mode,
  thermalWidth,
  printSettings,
  shopSettings,
  logoPreviewUrl,
  onModeChange,
  onPaperWidthChange,
  onCopyContact,
}: ReceiptPreviewCardProps) {
  const { t } = useTranslation("pos");
  const { t: ot } = useTranslation("owner");
  const addressLine = composeAddress(shopSettings as unknown as Record<string, string>);

  return (
    <div
      id="settings-receipt-preview"
      className="mx-auto w-full overflow-hidden rounded-2xl border border-line bg-raised shadow-elev1 print:w-full print:border-none"
      style={{
        // Thermal widths are physical millimetres (58/80mm paper); the
        // previous `px` value squeezed the preview into an 80px strip.
        maxWidth: mode === "thermal" ? `${thermalWidth}mm` : undefined,
      }}
    >
      <div className="flex flex-wrap items-center gap-2 border-b border-line/60 bg-sunken/40 px-4 py-3">
        <span
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-accent/15 bg-accent/10 text-accent"
          aria-hidden="true"
        >
          <Receipt size={14} />
        </span>
        <span className="text-sm font-bold text-content">
          {ot("settings.receiptPreview")}
        </span>
        <span className="me-auto inline-flex items-center gap-1.5 rounded-full border border-success-line bg-success-bg px-2 py-0.5 text-[11px] font-bold text-success-content">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-success" aria-hidden="true" />
          {ot("settings.live")}
        </span>
        <SecondarySwitcher
          tabs={[
            { id: "digital", label: ot("settings.receiptModeDigital") },
            { id: "80mm", label: ot("settings.receiptMode80") },
            { id: "58mm", label: ot("settings.receiptMode58") },
          ]}
          value={mode === "digital" ? "digital" : `${thermalWidth}mm`}
          onChange={(id) => {
            if (id === "digital") {
              onModeChange("digital", thermalWidth);
            } else {
              const width = id === "58mm" ? 58 : 80;
              onModeChange("thermal", width);
              onPaperWidthChange(width);
            }
          }}
          label={ot("settings.receiptPreview")}
          className="border-none bg-transparent p-0"
        />
        <button
          type="button"
          onClick={() => window.print()}
          className="min-h-9 rounded-lg border border-line p-2 hover:border-accent hover:text-accent"
          aria-label={ot("settings.printReceipt")}
          title={ot("settings.printReceipt")}
        >
          <Printer size={14} aria-hidden="true" />
        </button>
      </div>
      <div className="bg-sunken/40 p-3">
        <div className="flex flex-col items-center gap-2 rounded-xl bg-raised p-4 text-center shadow-elev2 ring-1 ring-line/50">
        {printSettings.showLogo && logoPreviewUrl ? (
          <img
            src={logoPreviewUrl}
            alt=""
            className="h-10 w-10 object-contain rounded-lg border border-line bg-raised p-1"
          />
        ) : (
          <div className="h-10 w-10 rounded-lg border border-dashed border-line bg-sunken flex items-center justify-center">
            <Store size={16} className="text-content-secondary/40" />
          </div>
        )}
        <p className="text-sm font-semibold text-content leading-tight truncate max-w-full">
          {shopSettings.salon_name.trim() || ot("settings.shopNameFallback")}
        </p>
        {shopSettings.legal_name.trim() ? <p className="text-label-sm text-content-secondary truncate max-w-full">{shopSettings.legal_name.trim()}</p> : null}
        {shopSettings.tax_id.trim() ? <p className="text-label-sm text-content-secondary tabular-nums">{ot("settings.taxId")}: {shopSettings.tax_id.trim()}</p> : null}
        {shopSettings.business_email.trim() ? <a href={`mailto:${shopSettings.business_email.trim()}`} dir="ltr" className="text-label-sm text-accent hover:underline break-all">{shopSettings.business_email.trim()}</a> : null}
        <div className="flex flex-wrap items-center justify-center gap-2 text-label-sm font-semibold text-content-secondary tabular-nums leading-relaxed">
          {shopSettings.shop_phone.trim() ? (
            <a href={`tel:${shopSettings.shop_phone.trim()}`} className="hover:text-accent hover:underline">{shopSettings.shop_phone.trim()}</a>
          ) : null}
          {shopSettings.shop_whatsapp.trim() ? (
            <a href={`https://wa.me/${shopSettings.shop_whatsapp.trim().replace(/\D/g, "")}`} target="_blank" rel="noopener noreferrer" className="hover:text-accent hover:underline">WhatsApp</a>
          ) : null}
          {!shopSettings.shop_phone.trim() && !shopSettings.shop_whatsapp.trim() ? ot("settings.contactFallback") : null}
          <button
            type="button"
            onClick={onCopyContact}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg hover:bg-sunken"
            aria-label={ot("settings.contactLabel")}
          >
            <Copy size={13} aria-hidden="true" />
          </button>
        </div>
        {addressLine ? (
          <p className="text-label-sm font-medium text-content-secondary leading-relaxed max-w-full break-words">{addressLine}</p>
        ) : null}
        {shopSettings.google_maps_url.trim() && (
          <a
            href={shopSettings.google_maps_url.trim()}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-label-sm font-semibold text-accent hover:underline"
          >
            <MapPin size={12} /> {ot("settings.openMap")} <ExternalLink size={13} />
          </a>
        )}
        <div className="w-full border-t border-dashed border-line my-1" />
        <p className="text-label-sm font-bold leading-relaxed text-content-secondary whitespace-pre-wrap break-words max-w-full">
          {shopSettings.receipt_footer.trim() || ot("settings.footerFallback")}
        </p>
        <p className="text-label-sm font-bold text-content-secondary/60">{ot("settings.currencyLine", { code: shopSettings.currency || "EGP" })}</p>
        {printSettings.showTax && Number(shopSettings.tax_rate || 0) > 0 && (
          <p className="text-label-sm font-bold text-content-secondary/60">
            {t("settings_tax.preview_tax", { rate: Number(shopSettings.tax_rate) })}
          </p>
        )}
        </div>
      </div>
    </div>
  );
}

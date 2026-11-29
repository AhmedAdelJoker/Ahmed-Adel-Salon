import { useState } from "react";
import { Package } from "lucide-react";
import { staticURL } from "@/services/api";
import { cn } from "@/lib/core/utils";
import type { InventoryProductAny } from "@/features/inventory/hooks/useInventoryForm";

/**
 * Product thumbnail: the uploaded image when one exists and loads, otherwise
 * the fallback tile. Never an empty/broken <img> — a 404 falls back to the
 * same tile the product would have without an image.
 */
export function ProductThumb({
  product,
  className,
  fallbackClassName,
}: {
  product: InventoryProductAny;
  className?: string;
  fallbackClassName?: string;
}) {
  const [broken, setBroken] = useState(false);
  const url = typeof product.image_url === "string" && product.image_url.trim() ? product.image_url : null;
  const src = url && !broken ? (url.startsWith("http") ? url : `${staticURL}${url}`) : null;

  return (
    <div
      className={cn(
        "flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-line/60 bg-sunken",
        className,
      )}
      aria-hidden="true"
    >
      {src ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          className="h-full w-full object-cover"
          onError={() => setBroken(true)}
        />
      ) : (
        <Package size={18} className={cn("text-content-secondary", fallbackClassName)} />
      )}
    </div>
  );
}

import { useTranslation } from "react-i18next";
import { cn } from "@/lib/core/utils";
import { formatQuantity, getUnitMeta } from "@/features/inventory";

interface StockBarProps {
  quantity: number;
  /** Alert threshold. Doubles as the bar's full scale: 2x threshold = 100%. */
  threshold: number;
  archived?: boolean;
  /**
   * The row's base unit ("g" / "ml" / "piece").
   *
   * The bar speaks the same unit convention as the table and the card: the
   * converted short label from `getUnitMeta` ("جم" / "مل" / "قطعة"), never the
   * raw unit string the API sends.
   */
  unit?: string | null;
  className?: string;
}

/**
 * A single-line "how full is this shelf" gauge.
 *
 * The full scale is deliberately twice the alert threshold: a product sitting
 * exactly at its threshold is already half a bar empty, which is the visual
 * language for "reorder soon". Without a threshold (0) the gauge is treated as
 * full and stays success-coloured -- there is nothing to be low against.
 *
 * Both numbers on the scale are BASE units -- the same grams / millilitres /
 * pieces the table prints next to it -- so the bar and the number beside it
 * can never disagree about how much is left.
 *
 * Colour ramp, by how close the line is to its alert limit:
 *   zero stock        -> danger   (urgent)
 *   at/below limit    -> warning  (reorder soon)
 *   above the limit   -> success  (healthy)
 * Archived rows render as a neutral, quiet bar regardless of quantity.
 */
export function StockBar({
  quantity,
  threshold,
  archived = false,
  unit,
  className,
}: StockBarProps) {
  const { t } = useTranslation("owner");
  const qty = Number(quantity || 0);
  const min = Number(threshold || 0);
  const ratio = min > 0 ? Math.min(1, Math.max(0, qty / (2 * min))) : 1;
  const width = Math.round(ratio * 100);
  const unitMeta = getUnitMeta(unit ?? "g");

  const tone = archived
    ? "bg-content-disabled/60"
    : qty <= 0
      ? "bg-danger"
      : min > 0 && qty <= min
        ? "bg-warning"
        : "bg-success";

  return (
    <div
      className={cn(
        "h-1.5 w-full overflow-hidden rounded-full bg-inset",
        className,
      )}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={width}
      aria-label={t("inventory.stockLevelAria", {
        quantity: formatQuantity(qty, unitMeta.value),
        threshold: formatQuantity(min, unitMeta.value),
      })}
    >
      <div
        className={cn(
          "h-full rounded-full transition-all duration-500 ease-out motion-reduce:transition-none",
          tone,
        )}
        style={{ width: `${width}%` }}
      />
    </div>
  );
}

export default StockBar;

/**
 * Money — one shape for every monetary figure in a table.
 *
 * `data-numeric` drives the global rule in `data-table.css` (tabular-nums +
 * end alignment, direction-aware) so figures line up in every column.
 */
import type { ReactNode } from "react";
import { cn, formatCurrency } from "@/lib/core/utils";

export function Money({
  value,
  signed = false,
  className,
  raw,
  currencyCode,
}: {
  value: number;
  /** Prefix a minus sign for negative values (expenses/refunds). */
  signed?: boolean;
  className?: string;
  /** Override the formatted text (e.g. a pre-formatted string). */
  raw?: ReactNode;
  /** Explicit currency label (e.g. a converted display currency). */
  currencyCode?: string;
}) {
  const text = raw ?? `${signed && value < 0 ? "−" : ""}${formatCurrency(Math.abs(value), currencyCode)}`;
  return (
    <span
      data-numeric
      dir="ltr"
      className={cn("inline-block whitespace-nowrap tabular-nums text-end", className)}
    >
      {text}
    </span>
  );
}

export default Money;

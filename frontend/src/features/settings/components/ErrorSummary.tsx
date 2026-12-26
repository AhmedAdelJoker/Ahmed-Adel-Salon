import { useEffect, useId, useRef } from "react";
import { AlertTriangle } from "lucide-react";

import { cn } from "@/lib/core/utils";

export type ErrorSummaryItem = {
  /** DOM id of the field to focus; omit when the error has no field. */
  id?: string;
  label: string;
  message: string;
};

type ErrorSummaryProps = {
  title: string;
  items: ErrorSummaryItem[];
  /**
   * Bump on every submit attempt. The summary moves focus to itself whenever
   * it is shown after a submit, but not on unrelated re-renders.
   */
  focusKey?: number;
  className?: string;
};

/**
 * Focusable validation summary placed at the top of a form.
 *
 * Inline field errors stay authoritative; the summary exists for keyboard and
 * screen-reader users so a failed submit is announced and every error is one
 * link away from its input. Focus moves to the summary on submit, per the
 * standard accessible-form pattern.
 */
export function ErrorSummary({ title, items, focusKey, className }: ErrorSummaryProps) {
  const headingId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const lastFocusKey = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!items.length) return;
    if (focusKey === undefined || focusKey === lastFocusKey.current) return;
    lastFocusKey.current = focusKey;
    containerRef.current?.focus();
  }, [focusKey, items.length]);

  if (!items.length) return null;

  const focusField = (id: string) => {
    const node = document.getElementById(id);
    if (!node) return;
    const target = node.matches("input, select, textarea, button, [tabindex]")
      ? node
      : node.querySelector<HTMLElement>("input, select, textarea, button, [tabindex]");
    (target ?? node).focus();
  };

  return (
    <div
      ref={containerRef}
      tabIndex={-1}
      role="alert"
      aria-labelledby={headingId}
      className={cn(
        "rounded-2xl border border-danger-line bg-danger-bg px-4 py-3.5 shadow-elev1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger/60",
        className,
      )}
    >
      <p id={headingId} className="flex items-center gap-2 text-sm font-bold text-danger-content">
        <span
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-danger-bg text-danger-content ring-1 ring-danger-line"
          aria-hidden="true"
        >
          <AlertTriangle size={14} />
        </span>
        {title}
      </p>
      <ul className="mt-2 space-y-1 pe-4">
        {items.map((item, index) => (
          <li key={`${item.id ?? "err"}-${index}`} className="text-label-sm text-danger-content">
            {item.id ? (
              <a
                href={`#${item.id}`}
                onClick={(event) => {
                  event.preventDefault();
                  focusField(item.id as string);
                }}
                className="font-semibold underline underline-offset-2 hover:opacity-80"
              >
                {item.label}:
              </a>
            ) : (
              <span className="font-semibold">{item.label}: </span>
            )}{" "}
            {item.message}
          </li>
        ))}
      </ul>
    </div>
  );
}

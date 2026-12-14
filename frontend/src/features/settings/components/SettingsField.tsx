import type { ReactNode } from "react";
import { AlertCircle } from "lucide-react";

import { cn } from "@/lib/core/utils";

export type SettingsFieldRenderProps = {
  id: string;
  invalid: boolean;
  /** Ids of the hint and/or error text, for `aria-describedby`. */
  describedBy?: string;
  errorId: string;
};

type SettingsFieldProps = {
  id: string;
  label: ReactNode;
  /** Renders the asterisk and keeps it out of the accessible name. */
  required?: boolean;
  error?: string | null;
  hint?: ReactNode;
  /** Override when the hint already has a stable id used elsewhere. */
  hintId?: string;
  hintClassName?: string;
  /** Optional live counter (e.g. "12/255") rendered under the control. */
  counter?: ReactNode;
  icon?: ReactNode;
  className?: string;
  labelClassName?: string;
  children: (field: SettingsFieldRenderProps) => ReactNode;
};

/**
 * One form field: label, control, hint, counter and error with the aria
 * wiring done once. The render prop hands the control its ids so callers keep
 * full freedom over the actual input (Input, Select, Textarea, …) while the
 * relationship between label, hint and error can never drift.
 */
export function SettingsField({
  id,
  label,
  required,
  error,
  hint,
  hintId,
  hintClassName,
  counter,
  icon,
  className,
  labelClassName,
  children,
}: SettingsFieldProps) {
  const errorId = `${id}-error`;
  const resolvedHintId = hint ? (hintId ?? `${id}-hint`) : null;
  const describedBy =
    [resolvedHintId, error ? errorId : null].filter(Boolean).join(" ") || undefined;

  return (
    <div className={cn("space-y-2", className)}>
      <label
        htmlFor={id}
        className={cn(
          "flex items-center gap-2 text-[13px] font-semibold leading-tight text-content-secondary",
          labelClassName,
        )}
      >
        {icon ? (
          <span
            className="inline-flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-md bg-sunken text-content-secondary"
            aria-hidden="true"
          >
            {icon}
          </span>
        ) : null}
        <span className="min-w-0 truncate">{label}</span>
        {required ? (
          <span className="text-danger" aria-hidden="true">
            *
          </span>
        ) : null}
      </label>
      {children({ id, invalid: Boolean(error), describedBy, errorId })}
      {hint ? (
        <p
          id={resolvedHintId ?? undefined}
          className={cn("text-xs leading-relaxed text-content-tertiary", hintClassName)}
        >
          {hint}
        </p>
      ) : null}
      {counter}
      {error ? (
        <p
          id={errorId}
          role="alert"
          className="flex items-center gap-1.5 text-[13px] font-semibold leading-relaxed text-danger-content"
        >
          <AlertCircle size={14} className="shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  );
}

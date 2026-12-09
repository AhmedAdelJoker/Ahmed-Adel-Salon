import type { ReactNode } from "react";

export interface FormFieldProps {
  label: string;
  children: ReactNode;
}

/**
 * Label + control stack for the inventory modals.
 * The <label> wraps the control, so the accessible name is implicit and every
 * field keeps its visible label even when the layout collapses to one column.
 */
export function FormField({ label, children }: FormFieldProps) {
  return (
    <label className="block space-y-1.5">
      <span className="text-label-sm font-black text-content-tertiary">
        {label}
      </span>
      {children}
    </label>
  );
}

export default FormField;

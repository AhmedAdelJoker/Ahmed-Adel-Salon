import * as React from "react";
import { cn } from "@/lib/core/utils";

export interface SwitchProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  checked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
}

const Switch = React.forwardRef<HTMLButtonElement, SwitchProps>(
  (
    { className, checked = false, onCheckedChange, disabled = false, ...props },
    ref,
  ) => {
    const state = checked ? "checked" : "unchecked";

    return (
      <button
        ref={ref}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        data-state={state}
        onClick={() => {
          if (!disabled) onCheckedChange?.(!checked);
        }}
        className={cn(
          "peer inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-transparent p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:cursor-not-allowed disabled:opacity-50",
          className,
        )}
        {...props}
      >
        <span
          aria-hidden="true"
          data-state={state}
          className={cn(
            "inline-flex h-6 w-11 items-center rounded-full border border-line bg-line-strong p-0.5 shadow-sm transition-colors duration-300 data-[state=checked]:border-accent data-[state=checked]:bg-accent",
          )}
        >
          <span
            data-state={state}
            className={cn(
              "pointer-events-none block h-5 w-5 rounded-full bg-content-inverse shadow-md ring-0 transition-transform duration-300 data-[state=checked]:translate-x-5 data-[state=unchecked]:translate-x-0 rtl:data-[state=checked]:-translate-x-5",
            )}
          />
        </span>
      </button>
    );
  },
);

Switch.displayName = "Switch";

export { Switch };

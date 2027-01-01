import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/core/utils";

const badgeVariants = cva(
  "inline-flex w-fit shrink-0 items-center justify-center gap-1.5 overflow-hidden whitespace-nowrap rounded-md border px-2.5 py-1 text-[10px] font-bold transition-all",
  {
    variants: {
      variant: {
        default: "border-accent-soft bg-accent-soft text-accent",
        primary: "border-accent-soft bg-accent-soft text-accent",
        secondary: "border-line bg-sunken text-content-secondary",
        outline: "border-line bg-transparent text-content-secondary hover:bg-sunken",
        danger: "border-danger-soft bg-danger-soft text-danger-content",
        success: "border-success-soft bg-success-soft text-success-content",
        warning: "border-warning-soft bg-warning-soft text-warning-content",
        info: "border-info-soft bg-info-soft text-info-content",
      },
      size: {
        sm: "px-2 py-0.5 text-[9px]",
        md: "px-2.5 py-1 text-[10px]",
        lg: "px-3 py-1.5 text-xs",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "md",
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {
  asChild?: boolean;
}

function Badge({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: BadgeProps) {
  const Comp = asChild ? Slot : "span";

  return (
    <Comp
      data-slot="badge"
      className={cn(badgeVariants({ variant, size }), className)}
      {...props}
    />
  );
}

export { Badge, badgeVariants };

/**
 * StatusBadge — one shape for every status in every table.
 *
 * Maps a semantic tone to the shared `Badge` variants so status colours are
 * identical across the product. Use for state, not for counts or static labels.
 */
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/core/utils";

export type StatusTone = "success" | "warning" | "danger" | "info" | "neutral" | "accent";

const TONE_TO_VARIANT: Record<StatusTone, "success" | "warning" | "danger" | "info" | "secondary" | "default"> = {
  success: "success",
  warning: "warning",
  danger: "danger",
  info: "info",
  neutral: "secondary",
  accent: "default",
};

export function StatusBadge({
  tone,
  children,
  className,
  size = "sm",
  ...props
}: {
  tone: StatusTone;
  children: ReactNode;
  className?: string;
  size?: "sm" | "md" | "lg";
} & React.HTMLAttributes<HTMLSpanElement>) {
  return (
    <Badge
      variant={TONE_TO_VARIANT[tone]}
      size={size}
      className={cn("rounded-full font-black", className)}
      {...props}
    >
      {children}
    </Badge>
  );
}

export default StatusBadge;

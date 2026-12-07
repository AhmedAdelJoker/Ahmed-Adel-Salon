import { ArrowRight, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/core/utils";

export type InsightIconColor = "primary" | "success" | "warning" | "danger" | "info";

export interface InsightCardProps {
  icon: LucideIcon;
  iconColor: InsightIconColor;
  title: string;
  description: string;
  actionLabel: string;
  onAction: () => void;
}

export function InsightCard({ icon: Icon, iconColor, title, description, actionLabel, onAction }: InsightCardProps) {
  const colorMap: Record<InsightIconColor, string> = {
    primary: "text-accent bg-accent-soft",
    success: "text-success bg-success-soft",
    warning: "text-warning bg-warning-soft",
    danger: "text-danger bg-danger-soft",
    info: "text-info bg-info-soft",
  };
  return (
    <div className="px-1 py-2 space-y-2">
      <div className="flex items-start gap-3">
        <div className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg", colorMap[iconColor] || colorMap.primary)}>
          <Icon size={18} />
        </div>
        <div className="flex-1 min-w-0">
          <h5 className="text-sm font-bold text-content leading-tight">{title}</h5>
          <p className="text-xs font-medium text-content-secondary leading-relaxed mt-0.5 line-clamp-2">{description}</p>
        </div>
      </div>
      <Button
        variant="ghost"
        size="sm"
        className="w-full justify-start text-xs font-bold text-accent hover:bg-accent/5"
        onClick={onAction}
        aria-label={actionLabel}
      >
        {actionLabel} <ArrowRight size={12} className="ms-1" aria-hidden="true" />
      </Button>
    </div>
  );
}

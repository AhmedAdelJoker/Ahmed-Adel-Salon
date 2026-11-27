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
    primary: "text-primary bg-primary-soft",
    success: "text-success bg-success-soft",
    warning: "text-warning bg-warning-soft",
    danger: "text-danger bg-danger-soft",
    info: "text-info bg-info-soft",
  };
  return (
    <div className="p-4 rounded-2xl bg-sunken/50 border border-line/40 space-y-3">
      <div className="flex items-start gap-3">
        <div className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl", colorMap[iconColor] || colorMap.primary)}>
          <Icon size={18} />
        </div>
        <div className="flex-1 min-w-0">
          <h5 className="text-sm font-black text-content leading-tight">{title}</h5>
          <p className="text-xs font-bold text-content-secondary leading-relaxed mt-0.5 line-clamp-2">{description}</p>
        </div>
      </div>
      <Button
        variant="ghost"
        size="sm"
        className="w-full justify-start text-[10px] font-black uppercase tracking-widest text-primary hover:bg-primary/5"
        onClick={onAction}
        aria-label={actionLabel}
      >
        {actionLabel} <ArrowRight size={12} className="ms-1" aria-hidden="true" />
      </Button>
    </div>
  );
}

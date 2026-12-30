import type { LucideIcon } from "lucide-react";

import { cn, formatMoneyExact } from "@/lib/core/utils";

import type { Translator } from "./types";

export function FigureCell({ icon: Icon, label, value, hint, tone, ramp, closing }: { icon: LucideIcon; label: string; value: number; hint: string; tone?: "success" | "danger" | "accent"; ramp: string; closing?: boolean }) {
  return (
    <div className={cn("min-w-0 border-b border-e border-line p-4 lg:border-b-0", closing && "lg:border-e-0")} style={{ backgroundColor: ramp }}>
      <div className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-[0.14em] text-content-secondary">
        <Icon size={12} aria-hidden className={cn("shrink-0", tone === "success" ? "text-success-content" : tone === "danger" ? "text-danger-content" : tone === "accent" ? "text-content-accent" : "text-content-tertiary")} />
        <span className="min-w-0 break-words">{label}</span>
      </div>
      <p className={cn("cb-money mt-2 break-words font-mono text-lg font-bold tabular-nums sm:text-xl", tone === "success" ? "text-success-content" : tone === "danger" ? "text-danger-content" : "text-content")} dir="ltr">
        {formatMoneyExact(value)}
      </p>
      <p className="mt-1 break-words text-[10px] font-bold text-content-secondary">{hint}</p>
    </div>
  );
}

export function ComparisonGrid({ label, values, t, muted, compact }: { label: string; values: { opening: number; in: number; out: number; remaining: number; count: number }; t: Translator; muted?: boolean; compact?: boolean }) {
  const rows = [
    { k: "cashbox.monthlyOpening", v: values.opening },
    { k: "cashbox.tabIn", v: values.in, tone: "success" as const },
    { k: "cashbox.tabOut", v: values.out, tone: "danger" as const },
    { k: "cashbox.monthlyRemaining", v: values.remaining, strong: true },
  ];
  return (
    <div role="group" aria-label={label} className={cn(muted && "opacity-75")}>
      <div className={cn("grid gap-2", compact ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-4")}>
        {rows.map((r) => (
          <div key={r.k} className={cn("rounded-lg border border-line bg-raised/70 px-3 py-2", compact && "py-1.5")}>
            <p className="text-[10px] font-black uppercase tracking-[0.12em] text-content-tertiary">{t(r.k)}</p>
            <p className={cn("cb-money mt-1 break-words font-mono text-sm font-bold tabular-nums", r.tone === "success" ? "text-success-content" : r.tone === "danger" ? "text-danger-content" : "text-content", r.strong && "text-base")} dir="ltr">
              {formatMoneyExact(r.v)}
            </p>
          </div>
        ))}
      </div>
      <p className="mt-2 text-[11px] font-bold text-content-tertiary">{t("cashbox.monthlyMovements", { count: values.count })}</p>
    </div>
  );
}

export function SummaryCell({ label, value, tone, strong }: { label: string; value: string; tone?: "success" | "danger"; strong?: boolean }) {
  return (
    <div className="rounded-xl border border-line bg-sunken/60 p-2.5">
      <p className="text-[10px] font-black uppercase tracking-[0.12em] text-content-tertiary">{label}</p>
      <p className={cn("cb-money mt-0.5 break-words font-mono text-body-sm font-bold tabular-nums", tone === "success" ? "text-success-content" : tone === "danger" ? "text-danger-content" : "text-content", strong && "text-title-sm")} dir="ltr">{value}</p>
    </div>
  );
}

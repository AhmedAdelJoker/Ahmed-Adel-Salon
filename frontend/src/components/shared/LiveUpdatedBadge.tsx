import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/core/utils";

/**
 * Live "updated Xs ago" indicator for data surfaces fed by React Query +
 * WebSocket. Ticks once a second locally so the age stays honest between
 * refetches; the dot pulses while the data is fresh (< 30s).
 */
export default function LiveUpdatedBadge({
  updatedAt,
  className,
}: {
  updatedAt?: number | null;
  className?: string;
}) {
  const { t } = useTranslation("common");
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!updatedAt) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [updatedAt]);

  if (!updatedAt) return null;

  const seconds = Math.max(0, Math.floor((now - updatedAt) / 1000));
  const fresh = seconds < 30;
  const label =
    seconds < 10
      ? t("freshness.justNow")
      : seconds < 60
        ? t("freshness.secondsAgo", { count: seconds })
        : seconds < 3600
          ? t("freshness.minutesAgo", { count: Math.floor(seconds / 60) })
          : t("freshness.hoursAgo", { count: Math.floor(seconds / 3600) });

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 text-[11px] font-bold tabular-nums",
        fresh ? "text-success" : "text-content-secondary",
        className,
      )}
      aria-live="off"
    >
      <span
        className={cn(
          "h-1.5 w-1.5 rounded-full",
          fresh ? "animate-pulse bg-success" : "bg-content-tertiary",
        )}
      />
      {label}
    </span>
  );
}

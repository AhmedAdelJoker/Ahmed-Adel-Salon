import { useRef } from "react";
import type { LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/core/utils";

export interface SecondarySwitcherTab {
  id: string;
  label: string;
  icon?: LucideIcon;
}

/**
 * One secondary switcher for embedded panels. Uses group semantics instead of
 * a nested tablist: state is announced with aria-pressed, and arrows/Home/End
 * follow the document direction so RTL works the same way as the outer tabs.
 */
export default function SecondarySwitcher({
  tabs,
  value,
  onChange,
  label,
  disabled = false,
  className,
}: {
  tabs: SecondarySwitcherTab[];
  value: string;
  onChange: (id: string) => void;
  label: string;
  disabled?: boolean;
  className?: string;
}) {
  const { i18n } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const isRtl =
    (i18n.resolvedLanguage || i18n.language || "ar").startsWith("ar") ||
    document.documentElement.dir === "rtl";

  const select = (index: number) => {
    const next = tabs[(index + tabs.length) % tabs.length];
    if (!next || next.id === value) return;
    onChange(next.id);
    containerRef.current
      ?.querySelectorAll<HTMLButtonElement>("[data-secondary-switcher-tab]")
      [tabs.indexOf(next)]?.focus();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const index = tabs.findIndex((tab) => tab.id === value);
    if (index < 0) return;
    let nextIndex: number | null = null;
    if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = tabs.length - 1;
    else if (
      event.key === "ArrowDown" ||
      (isRtl ? event.key === "ArrowLeft" : event.key === "ArrowRight")
    )
      nextIndex = index + 1;
    else if (
      event.key === "ArrowUp" ||
      (isRtl ? event.key === "ArrowRight" : event.key === "ArrowLeft")
    )
      nextIndex = index - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    select(nextIndex);
  };

  return (
    <div
      ref={containerRef}
      role="group"
      aria-label={label}
      onKeyDown={handleKeyDown}
      className={cn(
        "flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-sunken p-1.5",
        className,
      )}
    >
      {tabs.map((tab, index) => {
        const Icon = tab.icon;
        const active = tab.id === value;
        return (
          <button
            key={tab.id}
            type="button"
            data-secondary-switcher-tab
            disabled={disabled}
            aria-pressed={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(tab.id)}
            className={cn(
              "flex items-center gap-2 rounded-xl px-5 py-3 text-label-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-50",
              active
                ? "bg-accent text-on-accent shadow-premium"
                : "text-content-secondary hover:bg-raised hover:text-content",
            )}
          >
            {Icon ? <Icon size={16} aria-hidden="true" /> : null}
            <span>{tab.label}</span>
          </button>
        );
      })}
    </div>
  );
}

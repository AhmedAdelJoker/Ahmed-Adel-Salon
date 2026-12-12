import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/core/utils";
import type { SettingsSearchDestination } from "@/features/settings/types";

type SettingsSearchProps = {
  destinations: SettingsSearchDestination[];
  placeholder: string;
  ariaLabel: string;
  noResultsLabel: string;
  /** Renders the "in <tab>" suffix for a destination. */
  tabSuffix: (tabId: string) => string;
  onNavigate: (dest: SettingsSearchDestination) => void;
  className?: string;
};

/**
 * Settings search as a proper combobox: ArrowUp/ArrowDown move through the
 * results, Enter opens the active one, Escape closes. The active option is
 * exposed via `aria-activedescendant` so screen readers announce it, and it
 * is scrolled into view without stealing focus from the input.
 */
export function SettingsSearch({
  destinations,
  placeholder,
  ariaLabel,
  noResultsLabel,
  tabSuffix,
  onNavigate,
  className,
}: SettingsSearchProps) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const listboxId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const rootRef = useRef<HTMLDivElement>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return destinations.filter((d) => d.label.toLowerCase().includes(q));
  }, [destinations, query]);

  const showList = open && query.trim().length > 0;
  const clampedIndex = filtered.length
    ? Math.min(activeIndex, filtered.length - 1)
    : 0;
  const activeId =
    showList && filtered[clampedIndex]
      ? `settings-search-option-${filtered[clampedIndex].id}`
      : undefined;

  // Keep the active option visible while navigating with the keyboard.
  useEffect(() => {
    if (!showList || !activeId) return;
    const node = document.getElementById(activeId);
    if (node && typeof node.scrollIntoView === "function") {
      node.scrollIntoView({ block: "nearest" });
    }
  }, [activeId, showList]);

  const choose = (dest: SettingsSearchDestination) => {
    setOpen(false);
    setQuery("");
    setActiveIndex(0);
    onNavigate(dest);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      setOpen(false);
      return;
    }
    if (!filtered.length) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((i) => (i + 1) % filtered.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((i) => (i - 1 + filtered.length) % filtered.length);
    } else if (event.key === "Home") {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setActiveIndex(filtered.length - 1);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const dest = filtered[clampedIndex] ?? filtered[0];
      if (dest) choose(dest);
    }
  };

  return (
    <div
      ref={rootRef}
      className={cn("relative", className)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setOpen(false);
        }
      }}
    >
      <Search
        size={15}
        className="absolute start-3.5 top-1/2 -translate-y-1/2 text-content-secondary"
        aria-hidden="true"
      />
      <Input
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActiveIndex(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        aria-label={ariaLabel}
        role="combobox"
        aria-expanded={showList}
        aria-controls={listboxId}
        aria-activedescendant={activeId}
        aria-autocomplete="list"
        autoComplete="off"
        className="h-11 ps-10 rounded-xl bg-raised border-line/60 font-medium"
      />
      {showList && (
        <div
          id={listboxId}
          role="listbox"
          className="absolute inset-x-0 top-full z-30 mt-2 max-h-72 overflow-y-auto rounded-2xl border border-line bg-raised p-1.5 shadow-premium"
        >
          {filtered.length === 0 ? (
            <p className="px-3 py-2 text-label-sm font-semibold text-content-secondary">
              {noResultsLabel}
            </p>
          ) : (
            filtered.map((dest, index) => (
              <button
                key={dest.id}
                id={`settings-search-option-${dest.id}`}
                type="button"
                role="option"
                aria-selected={index === clampedIndex}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => choose(dest)}
                className={cn(
                  "flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-start text-label-sm font-semibold text-content transition-colors",
                  index === clampedIndex ? "bg-sunken" : "hover:bg-sunken",
                )}
              >
                <span className="min-w-0 truncate">{dest.label}</span>
                <span className="shrink-0 text-[11px] font-bold text-content-secondary">
                  {tabSuffix(dest.tab)}
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Search, X } from "lucide-react";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/core/utils";
import type { SettingsSearchDestination } from "@/features/settings/types";

type SettingsSearchProps = {
  destinations: SettingsSearchDestination[];
  placeholder: string;
  ariaLabel: string;
  noResultsLabel: string;
  /** Accessible name for the clear-query button; falls back to the aria label. */
  clearLabel?: string;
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
  clearLabel,
  tabSuffix,
  onNavigate,
  className,
}: SettingsSearchProps) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const listboxId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listboxRef = useRef<HTMLDivElement>(null);
  const [anchor, setAnchor] = useState<{
    top: number;
    bottom: number;
    left: number;
    width: number;
    flip: boolean;
  }>({ top: 0, bottom: 0, left: 0, width: 0, flip: false });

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

  // The listbox renders in a portal (below) anchored to the input. Track the
  // anchor while open so scrolling/resizing keeps it attached; the height is
  // capped to the space left in the viewport so the fixed mobile bottom nav
  // never covers the last options.
  useEffect(() => {
    if (!showList) return;
    const updateAnchor = () => {
      const rect = inputRef.current?.getBoundingClientRect();
      if (!rect) return;
      // Flip upward when the space below cannot fit the list: on mobile the
      // input sits just above the fixed bottom nav, and a downward list
      // would render off-viewport (and untappable) instead of merely under
      // the nav.
      const flip =
        window.innerHeight - rect.bottom < 240 && rect.top > 240;
      setAnchor({
        top: rect.bottom + 8,
        bottom: window.innerHeight - rect.top + 8,
        left: rect.left,
        width: rect.width,
        flip,
      });
    };
    updateAnchor();
    window.addEventListener("resize", updateAnchor);
    window.addEventListener("scroll", updateAnchor, true);
    return () => {
      window.removeEventListener("resize", updateAnchor);
      window.removeEventListener("scroll", updateAnchor, true);
    };
  }, [showList]);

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
        const next = event.relatedTarget as Node | null;
        // The listbox is portalled to <body>, so containment must check it
        // separately or clicking an option would blur-close the list first.
        if (
          !event.currentTarget.contains(next) &&
          !listboxRef.current?.contains(next)
        ) {
          setOpen(false);
        }
      }}
    >
      <span
        className="pointer-events-none absolute start-3 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md bg-sunken text-content-secondary"
        aria-hidden="true"
      >
        <Search size={13} />
      </span>
      <Input
        ref={inputRef}
        id="settings-search-input"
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
        className="h-11 rounded-xl border-line/60 bg-sunken/60 pe-4 ps-11 font-medium transition-colors focus:bg-raised md:pe-[4.5rem]"
      />
      {query ? (
        <button
          type="button"
          aria-label={clearLabel ?? ariaLabel}
          onClick={() => {
            setQuery("");
            setActiveIndex(0);
            rootRef.current?.querySelector<HTMLInputElement>("#settings-search-input")?.focus();
          }}
          className="absolute end-2.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-content-secondary transition-colors hover:bg-sunken hover:text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
        >
          <X size={14} aria-hidden="true" />
        </button>
      ) : (
        <kbd
          dir="ltr"
          aria-hidden="true"
          className="pointer-events-none absolute end-3 top-1/2 hidden -translate-y-1/2 items-center gap-1 rounded-md border border-line bg-raised px-1.5 py-0.5 font-mono text-[10px] font-bold text-content-tertiary md:inline-flex"
        >
          Ctrl K
        </kbd>
      )}
      {showList &&
        createPortal(
          // Portalled to <body> at root level: inside the aside's stacking
          // context (backdrop-blur card) no z-index could clear the fixed
          // mobile bottom nav (z-50), so the last options rendered under it
          // and intercepted taps. Fixed positioning is anchored to the input
          // rect above and capped to the remaining viewport height.
          <div
            ref={listboxRef}
            id={listboxId}
            role="listbox"
            // Safari does not focus buttons on tap, so the input blur fires
            // on mousedown with a null relatedTarget and would close the
            // list before the click lands. Preventing the default keeps
            // focus (and the list) alive until the click dispatches;
            // keyboard navigation is unaffected.
            onMouseDown={(event) => event.preventDefault()}
            style={{
              position: "fixed",
              ...(anchor.flip
                ? { bottom: anchor.bottom }
                : { top: anchor.top }),
              left: anchor.left,
              width: anchor.width,
              maxHeight:
                typeof window !== "undefined"
                  ? Math.max(
                      120,
                      (anchor.flip
                        ? window.innerHeight - anchor.bottom
                        : window.innerHeight - anchor.top) - 88,
                    )
                  : 288,
            }}
            className="z-[70] overflow-y-auto rounded-2xl border border-line bg-raised p-1.5 shadow-elev3"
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
                  "flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-start text-sm font-medium text-content transition-colors",
                  index === clampedIndex
                    ? "bg-accent/10 text-accent"
                    : "hover:bg-sunken",
                )}
              >
                <span className="min-w-0 truncate">{dest.label}</span>
                <span className="shrink-0 text-[11px] font-bold text-content-secondary">
                  {tabSuffix(dest.tab)}
                </span>
              </button>
            ))
          )}
          </div>,
          document.body,
        )}
    </div>
  );
}

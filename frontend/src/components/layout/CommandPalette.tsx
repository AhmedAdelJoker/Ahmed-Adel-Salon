import { useEffect, useMemo, useState } from "react";
import { CalendarPlus, ChevronRight, Receipt, Search, UserPlus } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAuth } from "@/context/AuthContext";
import { hasRoleAccess } from "@/lib/access/roles";
import api from "@/services/api";
import {
  getSearchCategories,
  getSearchEntries,
  routeKey,
  SEARCH_CATEGORY_KEYS,
  type NavItem,
} from "@/app/route-registry";

export default function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const navigate = useNavigate();
  const { user } = useAuth();
  const { t } = useTranslation("routes");

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setOpen((current) => !current);
      }

      if (event.key === "Escape") {
        setOpen(false);
      }
    };

    const handleCustomOpen = () => setOpen(true);

    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("open-command-palette", handleCustomOpen);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("open-command-palette", handleCustomOpen);
    };
  }, []);

  // Labels are translated before filtering so the English UI searches English
  // words, not the Arabic labels the registry stores.
  const localizedEntries = useMemo(
    () =>
      // The palette used to be a static list with no role filter, so any role
      // could jump to owner-only pages and get bounced by the guard.
      getSearchEntries()
        .filter((entry: NavItem) =>
          hasRoleAccess(user, entry.roles as string[], entry.to),
        )
        .map((entry) => ({
          ...entry,
          label: t(`nav.${routeKey(entry.to)}`, {
            defaultValue: entry.label,
          }),
        })),
    [user, t],
  );

  const filteredLinks = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return localizedEntries;

    return localizedEntries.filter((entry) => {
      const category = entry.searchCategory
        ? t(`category.${SEARCH_CATEGORY_KEYS[entry.searchCategory]}`)
        : "";
      return `${entry.label} ${category}`.toLowerCase().includes(term);
    });
  }, [query, localizedEntries, t]);

  const groupedLinks = useMemo(
    () =>
      getSearchCategories()
        .map((category) => ({
          category,
          label: t(`category.${SEARCH_CATEGORY_KEYS[category]}`, {
            defaultValue: category,
          }),
          entries: filteredLinks.filter(
            (entry) => entry.searchCategory === category,
          ),
        }))
        .filter((group) => group.entries.length > 0),
    [filteredLinks, t],
  );

  const [entityResults, setEntityResults] = useState<any[]>([]);

  // Entity search (customers/invoices/employees/services/products) via the
  // universal backend search; debounced and only while the palette is open.
  useEffect(() => {
    const term = query.trim();
    if (!open || term.length < 2) {
      setEntityResults([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await api.get("/search/universal", { params: { q: term } });
        if (!cancelled)
          setEntityResults(Array.isArray(res.data) ? res.data : []);
      } catch {
        if (!cancelled) setEntityResults([]);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query]);

  const FRONT_DESK_ROLES = ["OWNER", "ADMIN", "MANAGER", "CASHIER"];
  const quickActions = [
    {
      key: "newCustomer",
      label: t("ui.newCustomer"),
      icon: UserPlus,
      roles: FRONT_DESK_ROLES,
      path: "/customers",
      run: () => navigate("/customers", { state: { openCreate: true } }),
    },
    {
      key: "newBooking",
      label: t("ui.newBooking"),
      icon: CalendarPlus,
      roles: FRONT_DESK_ROLES,
      path: "/appointments",
      run: () => {
        const now = new Date();
        const fmt = (d: Date) =>
          `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        navigate("/appointments", {
          state: { createAtSlot: { date: fmt(now) } },
        });
      },
    },
    {
      key: "newInvoice",
      label: t("ui.newInvoice"),
      icon: Receipt,
      roles: FRONT_DESK_ROLES,
      path: "/pos",
      run: () => navigate("/pos"),
    },
  ]
    .filter((action) => hasRoleAccess(user, action.roles, action.path))
    .filter((action) => {
      const term = query.trim().toLowerCase();
      return !term || action.label.toLowerCase().includes(term);
    });

  // The universal search's `to` URLs predate the detail routes for customers
  // and invoices; build those two from the entity type instead.
  const entityPath = (item: any): string => {
    if (item.type === "customer") return `/customers/${item.id}`;
    if (item.type === "invoice")
      return `/invoices?q=${encodeURIComponent(String(item.label ?? ""))}`;
    return String(item.to ?? "/");
  };
  const entityTypeLabel = (type: string) =>
    t(`ui.type${type.charAt(0).toUpperCase()}${type.slice(1)}`, {
      defaultValue: type,
    });

  const handleSelect = (to: string) => {
    navigate(to);
    setOpen(false);
    setQuery("");
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent
        className="max-w-xl border-none bg-transparent p-0 shadow-none"
        showCloseButton={false}
      >
        <DialogTitle className="sr-only">
          {t("ui.searchTitle")}
        </DialogTitle>
        <DialogDescription className="sr-only">
          {t("ui.searchDescription")}
        </DialogDescription>

        <div className="overflow-hidden rounded-premium border border-line bg-raised shadow-premium">
          <div className="flex items-center gap-3 border-b border-line px-5 py-4">
            <Search size={18} className="text-accent" />
            <input
              autoFocus
              aria-label={t("ui.searchLabel")}
              placeholder={t("ui.searchPlaceholder")}
              className="flex-1 bg-transparent text-start text-sm font-bold text-content outline-none placeholder:text-content-secondary/60"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <span className="rounded border border-line bg-sunken px-1.5 py-0.5 text-[11px] font-bold text-content-secondary">
              ESC
            </span>
          </div>

          <div className="max-h-96 overflow-y-auto p-2">
            {quickActions.length > 0 && (
              <section className="mb-2">
                <div className="mb-1 px-3 text-[11px] font-bold text-content-secondary/60">
                  {t("ui.actionsTitle")}
                </div>
                <div className="space-y-0.5">
                  {quickActions.map((action) => {
                    const Icon = action.icon;
                    return (
                      <button
                        key={action.key}
                        type="button"
                        onClick={() => {
                          action.run();
                          setOpen(false);
                          setQuery("");
                        }}
                        className="group flex w-full items-center justify-between rounded-lg px-3 py-2 text-start transition hover:bg-sunken"
                      >
                        <div className="flex items-center gap-3">
                          <div className="flex h-8 w-8 items-center justify-center rounded bg-accent/10 text-accent">
                            <Icon size={16} />
                          </div>
                          <div className="text-sm font-bold text-content">
                            {action.label}
                          </div>
                        </div>
                        <ChevronRight
                          size={14}
                          className="text-content-secondary/40 rtl:rotate-180"
                        />
                      </button>
                    );
                  })}
                </div>
              </section>
            )}
            {entityResults.length > 0 && (
              <section className="mb-2">
                <div className="mb-1 px-3 text-[11px] font-bold text-content-secondary/60">
                  {t("ui.resultsTitle")}
                </div>
                <div className="space-y-0.5">
                  {entityResults.map((item: any) => (
                    <button
                      key={`${item.type}-${item.id}`}
                      type="button"
                      onClick={() => handleSelect(entityPath(item))}
                      className="group flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-start transition hover:bg-sunken"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-sm font-bold text-content">
                          {item.label}
                        </div>
                        {item.sub && (
                          <div className="truncate text-[11px] font-bold text-content-secondary">
                            {item.sub}
                          </div>
                        )}
                      </div>
                      <span className="shrink-0 rounded-md bg-sunken px-1.5 py-0.5 text-[11px] font-black text-content-secondary">
                        {entityTypeLabel(String(item.type ?? ""))}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}
            {filteredLinks.length ? (
              groupedLinks.map((group) => (
                <section key={group.category} className="mb-2 last:mb-0">
                  <div className="mb-1 px-3 text-[11px] font-bold text-content-secondary/60">
                    {group.label}
                  </div>
                  <div className="space-y-0.5">
                    {group.entries.map((link) => {
                      const Icon = link.icon;
                      return (
                        <button
                          key={link.to}
                          type="button"
                          onClick={() => handleSelect(link.to)}
                          className="group flex w-full items-center justify-between rounded-lg px-3 py-2 text-start transition hover:bg-sunken"
                        >
                          <div className="flex items-center gap-3">
                            <div className="flex h-8 w-8 items-center justify-center rounded bg-sunken text-content-secondary group-hover:text-accent">
                              <Icon size={16} />
                            </div>
                            <div className="text-start">
                              <div className="text-sm font-bold text-content">
                                {link.label}
                              </div>
                            </div>
                          </div>
                          <ChevronRight
                            size={14}
                            className="text-content-secondary/40 rtl:rotate-180"
                          />
                        </button>
                      );
                    })}
                  </div>
                </section>
              ))
            ) : quickActions.length === 0 && entityResults.length === 0 ? (
              <div className="flex min-h-40 flex-col items-center justify-center p-6 text-center text-content-secondary">
                <Search size={32} className="mb-2 opacity-20" />
                <p className="text-sm font-bold">{t("ui.noResults")}</p>
              </div>
            ) : null}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

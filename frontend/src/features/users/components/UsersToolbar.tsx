import type { Dispatch, SetStateAction } from "react";
import { Search, LayoutGrid, List } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/core/utils";
import { useTranslation } from "react-i18next";

export interface UsersToolbarProps {
  searchTerm: string;
  setSearchTerm: Dispatch<SetStateAction<string>>;
  viewMode: string;
  setViewMode: Dispatch<SetStateAction<string>>;
}

export function UsersToolbar({ searchTerm, setSearchTerm, viewMode, setViewMode }: UsersToolbarProps) {
  const { t } = useTranslation("owner");
  return (
    <>
      {/* Elegant Toolbar */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div className="relative flex-1 max-w-md group">
          <Search
            className="absolute right-4 top-1/2 -translate-y-1/2 text-content-secondary transition-colors group-focus-within:text-accent"
            size={16}
          />
          <Input
            placeholder={t("usersPanel.searchPlaceholder")}
            className="h-11 ps-4 pe-11 rounded-xl bg-sunken border-line focus:border-accent focus:bg-raised shadow-sm transition-all font-bold text-sm"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            aria-label={t("usersPanel.searchAria")}
          />
        </div>
        <div className="flex bg-raised p-1 rounded-xl border border-line shadow-sm">
          <button
            onClick={() => setViewMode("grid")}
            className={cn(
              "px-5 py-2 rounded-lg transition-all font-black text-[11px] flex items-center gap-1.5",
              viewMode === "grid"
                ? "bg-accent text-white shadow-md"
                : "text-content-secondary hover:bg-sunken hover:text-content",
            )}
          >
            <LayoutGrid size={14} /> {t("usersPanel.grid")}
          </button>
          <button
            onClick={() => setViewMode("table")}
            className={cn(
              "px-5 py-2 rounded-lg transition-all font-black text-[11px] flex items-center gap-1.5",
              viewMode === "table"
                ? "bg-accent text-white shadow-md"
                : "text-content-secondary hover:bg-sunken hover:text-content",
            )}
          >
            <List size={14} /> {t("usersPanel.list")}
          </button>
        </div>
      </div>
    </>
  );
}

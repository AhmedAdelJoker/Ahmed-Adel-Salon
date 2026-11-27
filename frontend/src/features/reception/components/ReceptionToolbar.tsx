/** Reception toolbar (moved from ReceptionBoard page). */
import { History, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useTranslation } from "react-i18next";

export default function ReceptionToolbar({
  searchTerm,
  onSearchChange,
  barberFilter,
  onBarberFilter,
  barbers,
  showDone,
  onToggleDone,
  doneCount,
}: {
  searchTerm: string;
  onSearchChange: (v: string) => void;
  barberFilter: string;
  onBarberFilter: (v: string) => void;
  barbers: any[];
  showDone: boolean;
  onToggleDone: () => void;
  doneCount: number;
}) {
  const { t } = useTranslation("reception");
  return (
    <div className="surface-toolbar flex flex-col md:flex-row flex-wrap gap-2 md:items-center justify-between">
      <div className="relative w-full lg:w-auto lg:flex-1 lg:max-w-md min-w-0">
        <Search
          size={16}
          className="absolute right-4 top-1/2 -translate-y-1/2 text-content-secondary"
        />
        <Input
          value={searchTerm}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={t("board.toolbar_search_placeholder")}
          className="h-11 pe-11 ps-4 rounded-xl"
          aria-label={t("board.toolbar_search_placeholder")}
        />
        {searchTerm && (
          <button
            onClick={() => onSearchChange("")}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-content-secondary hover:text-content transition-colors"
            aria-label={t("board.toolbar_clear")}
          >
            <X size={14} />
          </button>
        )}
      </div>

      <div className="flex items-center gap-3 flex-wrap w-full lg:w-auto">
        <Select value={barberFilter} onValueChange={onBarberFilter}>
          <SelectTrigger className="h-11 w-full lg:w-52 bg-sunken border-line rounded-xl font-bold text-xs">
            <SelectValue placeholder={t("board.toolbar_all_barbers")} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all" className="font-bold">
              {t("board.toolbar_all_barbers")}
            </SelectItem>
            {barbers.filter((b) => b.display_name && b.display_name.trim()).map((b) => (
              <SelectItem
                key={b.id}
                value={String(b.id)}
                className="font-bold"
              >
                {b.display_name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Button
          variant={showDone ? "primary" : "outline"}
          onClick={onToggleDone}
          className="h-11 px-4 rounded-xl font-black text-xs flex-1 lg:flex-none"
        >
          <History size={15} className="ms-1" />
          {t("board.toolbar_done_today", { count: doneCount })}
        </Button>
      </div>
    </div>
  );
}

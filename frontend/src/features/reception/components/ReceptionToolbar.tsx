/** Reception toolbar (moved from ReceptionBoard page). */
import { ChevronLeft, ChevronRight, History, Search, X } from "lucide-react";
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
import { getToday } from "@/lib/format/date";
import type { BarberOption } from "@/features/reception/types";

export default function ReceptionToolbar({
  searchTerm,
  onSearchChange,
  barberFilter,
  onBarberFilter,
  barbers,
  showDone,
  onToggleDone,
  doneCount,
  boardDate,
  onDateChange,
}: {
  searchTerm: string;
  onSearchChange: (v: string) => void;
  barberFilter: string;
  onBarberFilter: (v: string) => void;
  barbers: BarberOption[];
  showDone: boolean;
  onToggleDone: () => void;
  doneCount: number;
  /** ISO date (YYYY-MM-DD) of the board being shown; enables date nav. */
  boardDate?: string;
  onDateChange?: (dateIso: string) => void;
}) {
  const { t } = useTranslation("reception");

  const shiftDay = (days: number) => {
    if (!boardDate || !onDateChange) return;
    const d = new Date(`${boardDate}T00:00:00`);
    d.setDate(d.getDate() + days);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
      d.getDate(),
    ).padStart(2, "0")}`;
    onDateChange(iso);
  };

  // Salon-clock today (Africa/Cairo): the date input's max and the "today"
  // jump must match the day the server books, not the browser's UTC date.
  const todayIso = getToday();

  return (
    <div className="surface-toolbar flex flex-wrap items-center gap-2">
        <div className="relative w-full lg:w-auto lg:flex-1 lg:max-w-md min-w-0">
          <Search
            size={16}
            className="absolute start-4 top-1/2 -translate-y-1/2 text-content-secondary"
          />
          <Input
            value={searchTerm}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={t("board.toolbar_search_placeholder")}
            className="h-11 ps-11 pe-4 rounded-xl"
            aria-label={t("board.toolbar_search_placeholder")}
          />
          {searchTerm && (
            <button
              onClick={() => onSearchChange("")}
              className="absolute end-3 top-1/2 -translate-y-1/2 text-content-secondary hover:text-content transition-colors"
              aria-label={t("board.toolbar_clear")}
            >
              <X size={14} />
            </button>
          )}
        </div>

        {boardDate && onDateChange && (
          <div className="flex items-center gap-2">
            <Input
              type="date"
              dir="ltr"
              value={boardDate}
              max={todayIso}
              onChange={(e) => e.target.value && onDateChange(e.target.value)}
              aria-label={t("board.date_label")}
              className="h-11 w-40 rounded-xl text-center font-bold tabular-nums"
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => shiftDay(-1)}
              aria-label={t("board.date_label")}
              className="h-11 px-2.5 rounded-xl font-bold text-xs"
            >
              <ChevronLeft size={16} className="rtl:rotate-180" />
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => shiftDay(1)}
              disabled={boardDate >= todayIso}
              aria-label={t("board.date_label")}
              className="h-11 px-2.5 rounded-xl font-bold text-xs"
            >
              <ChevronRight size={16} className="rtl:rotate-180" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => onDateChange(todayIso)}
              disabled={boardDate === todayIso}
              className="h-11 px-3 rounded-xl font-black text-xs"
            >
              {t("board.date_today")}
            </Button>
          </div>
        )}

        <div className="flex items-center gap-3 flex-wrap w-full lg:w-auto">
          <Select value={barberFilter} onValueChange={onBarberFilter}>
            <SelectTrigger
              aria-label={t("board.toolbar_barber_filter")}
              className="h-11 flex-1 lg:flex-none lg:w-52 bg-sunken border-line rounded-xl font-bold text-xs"
            >
              <SelectValue placeholder={t("board.toolbar_all_barbers")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all" className="font-bold">
                {t("board.toolbar_all_barbers")}
              </SelectItem>
              {barbers.map((b) => (
                <SelectItem key={b.id} value={String(b.id)} className="font-bold">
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

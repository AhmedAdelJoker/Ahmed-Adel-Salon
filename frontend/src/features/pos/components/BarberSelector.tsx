import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { BarberRecord } from "@/features/pos/types";
import type { ID } from "@/types/common";
import { useTranslation } from "react-i18next";
import { Zap } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";

export interface BarberSelectorProps {
  selectedBarberId: string;
  setSelectedBarberId: Dispatch<SetStateAction<string>>;
  barbers: BarberRecord[];
  assignBarberToAll: (barberId: ID) => void;
  cartLength: number;
}

export const BarberSelector = ({
  selectedBarberId,
  setSelectedBarberId,
  barbers,
  assignBarberToAll,
  cartLength,
}: BarberSelectorProps) => {
  const { t } = useTranslation("pos");
  return (
    <Card className="p-3 space-y-2 bg-raised border-line/50 shadow-sm shrink-0">
      <div className="flex justify-between items-center">
        <label className="text-label-sm font-black uppercase text-content-secondary flex items-center gap-1">
          <Zap size={12} /> {t("barber.default_label")}
        </label>
        <Button
          variant="ghost"
          size="sm"
          className="h-10 px-3 text-label-sm font-black uppercase hover:bg-accent/10 hover:text-accent transition-all touch-target"
          onClick={() => assignBarberToAll(selectedBarberId)}
          disabled={!selectedBarberId || cartLength === 0}
        >
          {t("barber.assign_all")}
        </Button>
      </div>
      <Select value={selectedBarberId} onValueChange={setSelectedBarberId}>
        <SelectTrigger
          className="h-12 rounded-xl bg-sunken/50 border-none font-bold text-xs touch-target"
          aria-label={t("barber.select_ph")}
        >
          <SelectValue placeholder={t("barber.select_ph")} />
        </SelectTrigger>
        <SelectContent>
          {barbers.map((b) => (
            <SelectItem key={b.id as string} value={String(b.id)}>
              {b.display_name || b.displayName || b.full_name || b.fullName}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Card>
  );
};

export default BarberSelector;

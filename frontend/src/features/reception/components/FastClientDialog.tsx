/** Fast-client walk-in dialog (moved from ReceptionBoard page, no logic changes). */
import {
  Check,
  CheckCircle2,
  Clock,
  Loader2,
  Phone,
  RefreshCw,
  Scissors,
  Search,
  Star,
  User,
  UserPlus,
} from "lucide-react";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { formatCurrency, cn } from "@/lib/core/utils";
import type { TFunction } from "i18next";
import type {
  FastClientFormData,
  FoundCustomer,
} from "@/features/reception/hooks/useFastClientForm";
import type { ServiceCategoryChip } from "@/features/reception/utils/services";
import type {
  BarberOption,
  ServiceOption,
} from "@/features/reception/types";

export interface FastClientDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fastClientData: FastClientFormData;
  setFastClientData: (data: FastClientFormData) => void;
  foundCustomer: FoundCustomer | null;
  isSearchingCustomer: boolean;
  activeCategory: string;
  setActiveCategory: (value: string) => void;
  categoryChips: ServiceCategoryChip[];
  filteredServices: ServiceOption[];
  toggleService: (serviceId: number) => void;
  totalPrice: number;
  totalDuration: number;
  barbers: BarberOption[];
  onSubmit: (event: React.FormEvent) => void;
  saving?: boolean;
  appointmentTime?: string;
  onTimeChange: (time: string) => void;
  t: TFunction;
}

export default function FastClientDialog({
  open,
  onOpenChange,
  fastClientData,
  setFastClientData,
  foundCustomer,
  isSearchingCustomer,
  activeCategory,
  setActiveCategory,
  categoryChips,
  filteredServices,
  toggleService,
  totalPrice,
  totalDuration,
  barbers,
  onSubmit,
  saving = false,
  appointmentTime = "",
  onTimeChange,
  t,
}: FastClientDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:max-w-[850px] p-0 border-none bg-raised rounded-[2rem] shadow-premium overflow-hidden"
      >
        <DialogHeader className="p-6 sm:p-8 pb-5 bg-gradient-to-br from-accent to-accent-strong relative overflow-hidden">
          <div className="absolute top-0 right-0 w-full h-full bg-white/10 blur-[80px] pointer-events-none" />
          <div className="relative z-10 flex justify-between items-center">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-white/20 flex items-center justify-center text-white shadow-lg">
                <UserPlus size={24} />
              </div>
              <div>
                <DialogTitle className="text-xl sm:text-2xl font-black text-white tracking-tight">
                  {t("fast_client.title")}
                </DialogTitle>
                <DialogDescription className="text-white/60 font-bold mt-0.5 text-xs">
                  {t("fast_client.subtitle")}
                </DialogDescription>
              </div>
            </div>
          </div>
        </DialogHeader>

        <form
          onSubmit={onSubmit}
          className="p-4 sm:p-8 space-y-6 bg-raised relative flex-1 min-h-0 overflow-y-auto custom-scrollbar"
        >
          <div className="grid grid-cols-1 lg:grid-cols-[1.5fr_1fr] gap-6 lg:gap-10">
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2.5">
                  <label className="text-[11px] font-black text-content-secondary me-2 flex items-center gap-2">
                    <Phone size={12} className="text-accent" /> {t("fast_client.phone_label")}
                  </label>
                  <div className="relative group">
                    <Input
                      placeholder={t("fast_client.phone_placeholder")}
                      value={fastClientData.phone ?? ""}
                      onChange={(e) =>
                        setFastClientData({
                          ...fastClientData,
                          phone: e.target.value,
                        })
                      }
                      className="h-11 bg-sunken border-line focus:bg-white rounded-xl text-start ps-11 font-black transition-all"
                      required
                    />
                    <div className="absolute start-4 top-1/2 -translate-y-1/2 text-content-secondary">
                      {isSearchingCustomer ? (
                        <RefreshCw
                          size={16}
                          className="animate-spin text-accent"
                        />
                      ) : (
                        <Search size={16} />
                      )}
                    </div>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <label className="text-[11px] font-black text-content-secondary me-2 flex items-center gap-2">
                    <User size={12} className="text-accent" /> {t("fast_client.name_label")}
                  </label>
                  <Input
                    placeholder={t("fast_client.name_placeholder")}
                    value={fastClientData.firstName ?? ""}
                    onChange={(e) =>
                      setFastClientData({
                        ...fastClientData,
                        firstName: e.target.value,
                      })
                    }
                    className="h-11 bg-sunken border-line focus:bg-white rounded-xl text-start font-black transition-all"
                    required
                  />
                </div>
              </div>

              {foundCustomer && (
                <motion.div
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="p-4 rounded-xl bg-success-bg border border-success-line flex items-center justify-between"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-success-bg flex items-center justify-center text-success">
                      <Star size={20} fill="currentColor" />
                    </div>
                    <div>
                      <p className="text-[11px] font-black text-success">
                        {t("fast_client.vip_customer")}
                      </p>
                      <p className="text-[11px] font-bold text-success">
                        {t("fast_client.visits_count", { count: foundCustomer.visits_count })}
                      </p>
                    </div>
                  </div>
                  <Badge className="bg-success text-white font-black rounded-lg">
                    {t("fast_client.archived_data")}
                  </Badge>
                </motion.div>
              )}

              <div className="space-y-4">
                <div className="flex justify-between items-center">
                  <label className="text-[11px] font-black text-content-secondary me-2 flex items-center gap-2">
                    <Scissors size={12} className="text-accent" /> {t("fast_client.services_label")}
                  </label>
                  <Badge
                    variant="outline"
                    className="border-accent/20 text-accent font-black px-3 py-1 rounded-xl"
                  >
                    {fastClientData.serviceIds.length} {t("fast_client.services_selected")}
                  </Badge>
                </div>

                <div className="chip-scroller pb-1">
                  {categoryChips.map((cat) => (
                    <button
                      key={cat.value}
                      type="button"
                      onClick={() => setActiveCategory(cat.value)}
                      aria-pressed={activeCategory === cat.value}
                      className={cn(
                        "px-4 py-2 rounded-xl text-[11px] font-black transition-all border-2 whitespace-nowrap",
                        activeCategory === cat.value
                          ? "bg-accent border-accent text-white shadow-lg shadow-accent/20"
                          : "bg-sunken border-transparent text-content-secondary hover:text-accent",
                      )}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[300px] overflow-y-auto pe-2 custom-scrollbar">
                  {filteredServices.map((srv) => {
                    const isSelected = fastClientData.serviceIds.includes(
                      srv.id,
                    );
                    return (
                       <div
                          key={srv.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => toggleService(srv.id)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              toggleService(srv.id);
                            }
                          }}
                          className={cn(
                           "p-4 rounded-2xl border-2 cursor-pointer transition-all duration-300 relative group overflow-hidden",
                           isSelected
                             ? "bg-accent/5 border-accent shadow-sm"
                             : "bg-sunken border-transparent hover:border-line",
                         )} aria-pressed={isSelected}
                      >
                        {isSelected && (
                          <motion.div
                            initial={{ scale: 0.5, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            className="absolute top-2 end-2 w-5 h-5 bg-accent rounded-full flex items-center justify-center shadow-lg z-10"
                          >
                            <Check
                              size={12}
                              className="text-white"
                              strokeWidth={4}
                            />
                          </motion.div>
                        )}
                        <div className="space-y-1 relative z-10">
                          <p className="font-black text-[13px] text-content group-hover:text-accent transition-colors truncate">
                            {srv.name}
                          </p>
                          <div className="flex justify-between items-center mt-2">
                            <span className="text-xs font-black text-accent tabular-nums">
                              {formatCurrency(srv.price)}
                            </span>
                            <span className="text-[11px] font-bold text-content-secondary flex items-center gap-1">
                              <Clock size={13} /> {srv.duration_minutes || 30}{" "}
                              {t("fast_client.summary_minutes")}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="space-y-5">
              <div className="bg-sunken border border-line/40 rounded-[2rem] p-6 space-y-5 relative overflow-hidden">
                <div className="space-y-5 relative z-10">
                  <h4 className="text-[11px] font-black text-accent flex items-center gap-3">
                    <div className="w-1.5 h-1.5 rounded-full bg-accent motion-safe:animate-pulse" />{" "}
                    {t("fast_client.summary_title")}
                  </h4>

                  <div className="space-y-4">
                    <div className="flex justify-between items-center">
                      <span className="text-[11px] font-bold text-content-secondary">
                        {t("fast_client.summary_services")}
                      </span>
                      <span className="text-sm font-black text-content">
                        {fastClientData.serviceIds.length}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-[11px] font-bold text-content-secondary">
                        {t("fast_client.summary_duration")}
                      </span>
                      <span className="text-sm font-black text-content flex items-center gap-1.5">
                        {totalDuration}{" "}
                        <span className="text-[11px] text-content-secondary font-bold">
                          {t("fast_client.summary_minutes")}
                        </span>
                      </span>
                    </div>
                    <div className="pt-4 border-t border-line flex flex-col gap-2">
                      <span className="text-[11px] font-black text-content-secondary">
                        {t("fast_client.summary_total")}
                      </span>
                      <motion.span
                        key={totalPrice}
                        initial={{ scale: 0.95, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        className="text-3xl font-black text-success tabular-nums tracking-tighter"
                      >
                        {formatCurrency(totalPrice)}
                      </motion.span>
                    </div>
                  </div>
                </div>

                <div className="space-y-5 pt-5 border-t border-line relative z-10">
                  <div className="space-y-2.5">
                    <label className="text-[11px] font-black text-content-secondary me-1">
                      {t("fast_client.barber_label")}
                    </label>
                    <Select
                      value={fastClientData.employeeId}
                      onValueChange={(v) =>
                        setFastClientData({
                          ...fastClientData,
                          employeeId: v,
                        })
                      }
                    >
                      <SelectTrigger
                        aria-label={t("fast_client.barber_label")}
                        className="h-11 bg-raised border-line rounded-xl font-bold text-xs"
                      >
                        <SelectValue placeholder={t("fast_client.barber_auto")} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none" className="font-bold">
                          {t("fast_client.barber_auto")}
                        </SelectItem>
                        {barbers.map((b) => (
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
                  </div>

                  <div className="space-y-2.5">
                    <label className="text-[11px] font-black text-content-secondary me-1">
                      {t("fast_client.notes_label")}
                    </label>
                    <Input
                      placeholder={t("fast_client.notes_placeholder")}
                      value={fastClientData.notes ?? ""}
                      onChange={(e) =>
                        setFastClientData({
                          ...fastClientData,
                          notes: e.target.value,
                        })
                      }
                      className="h-11 bg-raised border border-line focus:bg-white rounded-xl text-start text-xs font-bold transition-all shadow-sm"
                    />
                  </div>
                </div>

                <div className="space-y-2.5 pt-4 border-t border-line">
                  <label className="text-[11px] font-black text-content-secondary me-1 flex items-center gap-2">
                    <Clock size={12} className="text-accent" /> {t("time.label")}
                  </label>
                  <div className="relative group">
                    <Input
                      type="time"
                      value={appointmentTime}
                      onChange={(e) => onTimeChange(e.target.value)}
                      className="h-11 bg-raised border border-line focus:bg-white rounded-xl text-start text-xs font-bold transition-all shadow-sm"
                    />
                  </div>
                </div>
              </div>

              <Button
                type="submit"
                disabled={saving || fastClientData.serviceIds.length === 0}
                className="w-full h-14 rounded-2xl bg-accent hover:bg-accent-strong text-white font-black text-base shadow-lg shadow-accent/20 transition-all active:scale-95 flex items-center justify-center gap-3"
              >
                {saving ? (
                  <Loader2 size={20} className="animate-spin" />
                ) : (
                  <CheckCircle2 size={20} />
                )}
                <span>
                  {saving ? t("fast_client.saving") : t("fast_client.save")}
                </span>
              </Button>
            </div>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Reception done-today panel (moved from ReceptionBoard page). */
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { CheckCheck, CheckCircle2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatCurrency } from "@/lib/core/utils";
import DoneCard from "@/features/reception/components/DoneCard";
import { EmptyState } from "@/components/shared/EmptyState";
import { useTranslation } from "react-i18next";
import type { ReceptionAppointment } from "@/features/reception/types";

export default function DonePanel({
  show,
  list,
  revenue,
}: {
  show: boolean;
  list: ReceptionAppointment[];
  revenue: number | string;
}) {
  const { t } = useTranslation("reception");
  const reduceMotion = useReducedMotion();
  return (
    <AnimatePresence>
      {show && (
        <motion.section
          id="done-panel"
          initial={reduceMotion ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
          transition={reduceMotion ? { duration: 0 } : undefined}
          className="rounded-[2rem] border border-line/60 bg-raised/60 backdrop-blur-xl p-5 sm:p-6"
        >
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-success-bg flex items-center justify-center text-success">
                <CheckCircle2 size={18} />
              </div>
              <div>
                <h3 className="text-sm font-black text-content">
                  {t("done_panel.title")}
                </h3>
                <p className="text-[11px] font-bold text-content-secondary">
                  {t("done_panel.subtitle", { count: list.length })}
                </p>
              </div>
            </div>
            <Badge className="bg-success-bg text-success border-none font-black rounded-lg px-3 py-1">
              {formatCurrency(revenue)}
            </Badge>
          </div>
          {list.length === 0 ? (
            <EmptyState variant="board"
              icon={CheckCheck}
              title={t("done_panel.empty_title")}
              message={t("done_panel.empty_desc")}
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
              {list.map((a) => (
                <DoneCard key={a.id} appt={a} />
              ))}
            </div>
          )}
        </motion.section>
      )}
    </AnimatePresence>
  );
}

/**
 * Walk-in queue panel for the reception board.
 *
 * The queue used to be rendered read-only: tickets could only be created and
 * moved through the API. It is the walk-in's entry point, so the desk needs
 * the whole lifecycle here: call, assign a provider, start the service,
 * convert to a session (which now creates the linked appointment), cancel.
 */
import { Megaphone, Play, UserCog, ArrowRightLeft, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { BarberOption, WalkInQueueEntry } from "@/features/reception/types";

const STATUS_VARIANT: Record<string, "warning" | "info" | "success"> = {
  waiting: "warning",
  called: "info",
  in_service: "success",
};

export default function WalkInQueuePanel({
  entries,
  barbers,
  canManage,
  busyId = null,
  onCall,
  onAssign,
  onStart,
  onConvert,
  onCancel,
}: {
  entries: WalkInQueueEntry[];
  barbers: BarberOption[];
  canManage: boolean;
  busyId?: number | null;
  onCall: (entry: WalkInQueueEntry) => void;
  onAssign: (entry: WalkInQueueEntry, barberId: number) => void;
  onStart: (entry: WalkInQueueEntry) => void;
  onConvert: (entry: WalkInQueueEntry) => void;
  onCancel: (entry: WalkInQueueEntry) => void;
}) {
  const { t } = useTranslation("reception");
  if (entries.length === 0) return null;

  return (
    <section
      aria-label={t("board.walkin_title", { count: entries.length })}
      className="rounded-2xl border border-line/60 bg-raised p-3 shadow-sm"
    >
      <h3 className="mb-2 text-xs font-black text-content">
        {t("board.walkin_title", { count: entries.length })}
      </h3>
      <div className="flex flex-wrap gap-2">
        {entries.map((entry) => {
          const busy = busyId === entry.id;
          const providerId =
            entry.assigned_employee_id ?? entry.requested_employee_id ?? null;
          const providerName =
            entry.assigned_barber_name ?? entry.requested_barber_name ?? null;
          return (
            <article
              key={entry.id}
              className="flex min-w-56 flex-col gap-2 rounded-xl border border-line/50 bg-sunken px-3 py-2 text-[11px] font-bold text-content-secondary"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-black tabular-nums text-content" dir="ltr">
                  {entry.ticket_no}
                </span>
                <span className="text-content">{entry.customer_name || "—"}</span>
                {entry.service_name && <span>· {entry.service_name}</span>}
                <Badge
                  variant={STATUS_VARIANT[entry.status] ?? "info"}
                  size="sm"
                  className="rounded-lg"
                >
                  {t(`board.queue_${entry.status}`, { defaultValue: entry.status })}
                </Badge>
              </div>

              <div className="flex items-center gap-1 text-[10px] text-content-tertiary">
                <UserCog size={12} aria-hidden="true" />
                {providerName || t("board.walkin_noProvider")}
              </div>

              {canManage && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {entry.status === "waiting" && (
                    <Button
                      size="sm"
                      className="h-8 min-h-0 text-[11px]"
                      disabled={busy}
                      onClick={() => onCall(entry)}
                    >
                      <Megaphone size={13} className="ms-1" />
                      {t("board.walkin_call")}
                    </Button>
                  )}

                  {entry.status !== "in_service" && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-8 min-h-0 text-[11px]"
                          disabled={busy}
                        >
                          <UserCog size={13} className="ms-1" />
                          {t("board.walkin_assign")}
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start" className="max-h-64 overflow-y-auto">
                        {barbers.map((barber) => (
                          <DropdownMenuItem
                            key={barber.id}
                            onSelect={() => onAssign(entry, Number(barber.id))}
                          >
                            {barber.display_name}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}

                  {entry.status === "called" && (
                    <Button
                      size="sm"
                      className="h-8 min-h-0 text-[11px]"
                      disabled={busy}
                      onClick={() => onStart(entry)}
                    >
                      <Play size={13} className="ms-1" />
                      {t("board.walkin_start")}
                    </Button>
                  )}

                  {(entry.status === "called" || entry.status === "in_service") && (
                    <Button
                      size="sm"
                      className="h-8 min-h-0 text-[11px]"
                      disabled={busy || providerId === null}
                      title={providerId === null ? t("board.walkin_needsProvider") : undefined}
                      onClick={() => onConvert(entry)}
                    >
                      <ArrowRightLeft size={13} className="ms-1" />
                      {t("board.walkin_convert")}
                    </Button>
                  )}

                  <Button
                    size="sm"
                    variant="dangerSoft"
                    className="h-8 min-h-0 text-[11px]"
                    disabled={busy}
                    onClick={() => onCancel(entry)}
                  >
                    <X size={13} className="ms-1" />
                    {t("board.walkin_cancel")}
                  </Button>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}


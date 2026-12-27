/** Reception BoardColumn (moved from ReceptionBoard page, no logic changes). */
import { Badge } from "@/components/ui/badge";
import { CardSkeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/core/utils";
import { EmptyState } from "@/components/shared/EmptyState";
import AppointmentCard from "@/features/reception/components/AppointmentCard";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { useDroppable } from "@dnd-kit/core";
import { useVirtualizer } from "@tanstack/react-virtual";

import { BOARD_VIRTUALIZE_THRESHOLD } from "@/features/reception/constants";
import type { BoardColumnDef } from "@/features/reception/constants";
import type { ReceptionAppointment } from "@/features/reception/types";

export default function BoardColumn({
  col,
  items,
  serverCount,
  loading,
  now,
  draggingId,
  dropCol,
  onEdit,
  onCancel,
  onReassign,
  onUpdateStatus,
  onOpenDetails,
  onOpenPOS,
}: {
  col: BoardColumnDef;
  items: ReceptionAppointment[];
  /** Unfiltered server count for this stage (shown when it differs). */
  serverCount?: number;
  loading: boolean;
  now: number;
  draggingId: number | null;
  dropCol: string | null;
  onEdit: (appt: ReceptionAppointment) => void;
  onCancel: (appt: ReceptionAppointment) => void;
  onReassign: (appt: ReceptionAppointment) => void;
  onUpdateStatus: (apptId: number, status: string) => void;
  onOpenDetails?: (appt: ReceptionAppointment) => void;
  onOpenPOS?: (appt: ReceptionAppointment) => void;
}) {
  const { t } = useTranslation("reception");
  const { setNodeRef, isOver: isDroppableOver } = useDroppable({ id: col.key });
  const isOver = isDroppableOver || dropCol === col.key;

  // Windowed rendering kicks in only above BOARD_VIRTUALIZE_THRESHOLD
  // cards: below that, plain map rendering keeps drag/layout animations
  // simple. estimateSize is just the first-paint guess — each row is
  // measured after mount (measureElement), so variable card heights are
  // fine. The virtualizer is always instantiated (hooks rules) and merely
  // disabled below the threshold.
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const shouldVirtualize = items.length > BOARD_VIRTUALIZE_THRESHOLD;
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    // Matches the cards' fixed uniform height (380px + row gap), so the
    // first paint before measurement is already close to final.
    estimateSize: () => 392,
    overscan: 5,
    enabled: shouldVirtualize && !loading,
  });

  const renderCard = (appt: ReceptionAppointment) => (
    <AppointmentCard
      key={appt.id}
      appt={appt}
      col={col}
      now={now}
      dragging={draggingId === appt.id}
      onEdit={onEdit}
      onCancel={onCancel}
      onReassign={onReassign}
      onUpdateStatus={onUpdateStatus}
      onOpenDetails={onOpenDetails}
      onOpenPOS={onOpenPOS}
    />
  );

  return (
    <div
      ref={setNodeRef}
      id={`board-col-${col.key}`}
      className={cn(
        "flex flex-col h-full rounded-3xl border overflow-hidden bg-raised/60 backdrop-blur-xl shadow-soft transition-all duration-300 min-h-0",
        col.theme.border,
        isOver && cn("ring-2 ring-inset bg-sunken/80", col.theme.dropRing),
      )}
    >
      {/* Stage colour bar — carries the stage colour without a solid
          header fill (contrast + calm surface). */}
      <div className={cn("h-1 w-full shrink-0", col.theme.dot)} aria-hidden="true" />

      {/* Column Header */}
      <div
        className={cn(
          "shrink-0 p-3 sm:p-5 border-b flex items-center justify-between gap-2 sm:gap-3",
          col.theme.headerBg,
          col.theme.border,
        )}
      >
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <div
            className={cn(
              "p-1.5 sm:p-2 rounded-lg sm:rounded-xl shadow-sm shrink-0",
              col.theme.iconBg,
            )}
          >
            <col.icon size={14} className="sm:hidden" />
            <col.icon size={16} className="hidden sm:block" />
          </div>
          <div className="min-w-0">
            <h3 className="text-xs sm:text-sm font-black text-content truncate">
              {t(`columns.${col.key}.title`, { defaultValue: col.title })}
            </h3>
            <p className="hidden sm:block text-[11px] font-bold text-content-secondary truncate">
              {t(`columns.${col.key}.desc`, { defaultValue: col.desc })}
            </p>
          </div>
        </div>
        <Badge
          className={cn(
            "rounded-lg px-3 py-1 text-[11px] font-black shrink-0",
            col.theme.count,
          )}
          aria-label={
            serverCount != null && serverCount !== items.length
              ? t("board.count_shown_of_total", {
                  shown: items.length,
                  total: serverCount,
                })
              : undefined
          }
          title={
            serverCount != null && serverCount !== items.length
              ? t("board.count_shown_of_total", {
                  shown: items.length,
                  total: serverCount,
                })
              : undefined
          }
        >
          {items.length}
          {serverCount != null && serverCount !== items.length && (
            <span className="opacity-70"> / {serverCount}</span>
          )}
        </Badge>
      </div>

      {/* Column Body */}
      <div
        ref={scrollRef}
        className={cn(
          "flex-1 min-h-0 overflow-y-auto custom-scrollbar p-2 sm:p-3",
          // space-y must be off in virtual mode: rows are absolutely
          // positioned, and flow margins would offset them.
          !shouldVirtualize && "space-y-2 sm:space-y-3",
        )}
      >
        {loading ? (
          <>
            <CardSkeleton />
            <CardSkeleton />
            <CardSkeleton />
          </>
        ) : items.length === 0 ? (
          <EmptyState variant="board"
            icon={col.icon}
            title={t("board.empty_column")}
            message={t("board.empty_column_desc")}
          />
        ) : shouldVirtualize ? (
          // Virtualized path: a spacer of the full scroll height holds
          // only the visible rows, each measured after mount.
          <div
            data-testid="board-virtual-spacer"
            className="relative"
            style={{ height: virtualizer.getTotalSize() }}
          >
            {virtualizer.getVirtualItems().map((virtualRow) => {
              const appt = items[virtualRow.index];
              return (
                <div
                  key={appt.id}
                  data-index={virtualRow.index}
                  ref={virtualizer.measureElement}
                  className="absolute top-0 left-0 w-full pb-3"
                  style={{ transform: `translateY(${virtualRow.start}px)` }}
                >
                  {renderCard(appt)}
                </div>
              );
            })}
          </div>
        ) : (
          items.map(renderCard)
        )}
      </div>
    </div>
  );
}

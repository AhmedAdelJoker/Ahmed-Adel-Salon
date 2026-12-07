/**
 * Reception kanban board assembly: stage tabs (mobile) + the four columns
 * inside a dnd-kit context (mouse, long-press touch, and keyboard drag).
 */
import { COLUMNS } from "@/features/reception/constants";
import BoardColumn from "@/features/reception/components/BoardColumn";
import { cn } from "@/lib/core/utils";
import { useTranslation } from "react-i18next";
import type {
  BoardColumnKey,
  ReceptionAppointment,
} from "@/features/reception/types";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import type { DragEndEvent, DragOverEvent, DragStartEvent } from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";

export default function ReceptionKanbanBoard({
  columnLists,
  loading,
  now,
  draggingId,
  setDraggingId,
  dropCol,
  setDropCol,
  onDrop,
  onEdit,
  onCancel,
  onReassign,
  onUpdateStatus,
  onOpenDetails,
  activeColumn,
  onColumnChange,
}: {
  columnLists: Record<string, ReceptionAppointment[]>;
  loading: boolean;
  now: number;
  draggingId: number | null;
  setDraggingId: React.Dispatch<React.SetStateAction<number | null>>;
  dropCol: string | null;
  setDropCol: React.Dispatch<React.SetStateAction<string | null>>;
  onDrop: (apptId: string, columnKey: string) => void;
  onEdit: (appt: ReceptionAppointment) => void;
  onCancel: (appt: ReceptionAppointment) => void;
  onReassign: (appt: ReceptionAppointment) => void;
  onUpdateStatus: (apptId: number, status: string) => void;
  onOpenDetails?: (appt: ReceptionAppointment) => void;
  /** Mobile/tablet stage selection (desktop always shows all columns). */
  activeColumn?: BoardColumnKey;
  onColumnChange?: (key: BoardColumnKey) => void;
}) {
  const { t } = useTranslation("reception");
  const active = activeColumn ?? "waiting";

  // Mouse: drag after 8px so card buttons/links still click normally.
  // Touch: long-press (200ms) so scrolling the column still works.
  // Keyboard: focus a card, Space to lift, arrows to move, Space to drop.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 200, tolerance: 8 },
    }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const handleDragStart = (event: DragStartEvent) => {
    setDraggingId(Number(event.active.id));
    setDropCol(null);
  };
  const handleDragOver = (event: DragOverEvent) => {
    setDropCol(event.over ? String(event.over.id) : null);
  };
  const handleDragEnd = (event: DragEndEvent) => {
    const apptId = String(event.active.id);
    const target = event.over ? String(event.over.id) : null;
    setDraggingId(null);
    setDropCol(null);
    if (target) onDrop(apptId, target);
  };
  const handleDragCancel = () => {
    setDraggingId(null);
    setDropCol(null);
  };

  const draggedAppt =
    draggingId == null
      ? null
      : (Object.values(columnLists)
          .flat()
          .find((a) => Number(a.id) === Number(draggingId)) ?? null);

  return (
    // Desktop: fill the rest of the viewport so columns scroll internally
    // instead of the whole page scrolling (the shell header + KPIs +
    // toolbar take roughly the offset below).
    <div className="flex min-h-0 flex-1 flex-col gap-3 lg:h-[calc(100dvh-26rem)] lg:flex-none">
      {/* Stage tabs — below lg the board is one stage at a time instead of
          four stacked columns the receptionist must scroll past. */}
      <div
        role="tablist"
        aria-label={t("board.stage_tabs")}
        className="flex gap-2 overflow-x-auto pb-1 lg:hidden"
      >
        {COLUMNS.map((col) => {
          const isActive = active === col.key;
          return (
            <button
              key={col.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onColumnChange?.(col.key)}
              className={cn(
                "flex h-11 shrink-0 items-center gap-2 rounded-full border px-4 text-xs font-black transition-colors",
                isActive
                  ? "border-accent bg-accent text-white shadow-soft"
                  : "border-line bg-raised text-content-secondary hover:text-content",
              )}
            >
              {t(`columns.${col.key}.title`, { defaultValue: col.title })}
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-[11px] font-black tabular-nums",
                  isActive ? "bg-white/25 text-white" : col.theme.count,
                )}
              >
                {(columnLists[col.key] ?? []).length}
              </span>
            </button>
          );
        })}
      </div>

      <DndContext
        sensors={sensors}
        collisionDetection={pointerWithin}
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDragEnd={handleDragEnd}
        onDragCancel={handleDragCancel}
      >
      {/* Equal tracks: all four stages share the same column width so
          the board reads as one symmetric grid; only the waiting card's
          internal layout differs (horizontal triage rows). */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 sm:gap-4 lg:grid-cols-4">
        {COLUMNS.map((col) => (
          <div
            key={col.key}
            className={cn(
              "min-h-[24rem] lg:h-full lg:min-h-0",
              active !== col.key && "hidden lg:block",
            )}
          >
            <BoardColumn
              col={col}
              items={columnLists[col.key] ?? []}
              loading={loading}
              now={now}
              draggingId={draggingId}
              dropCol={dropCol}
              onEdit={onEdit}
              onCancel={onCancel}
              onReassign={onReassign}
              onUpdateStatus={onUpdateStatus}
              onOpenDetails={onOpenDetails}
            />
          </div>
        ))}
      </div>

      <DragOverlay dropAnimation={null}>
        {draggedAppt ? (
          <div className="w-72 rotate-2 rounded-2xl border border-accent/40 bg-raised p-4 shadow-2xl">
            <p className="truncate text-sm font-black text-content">
              {draggedAppt.customer_name || "—"}
            </p>
            <p className="mt-1 truncate text-[11px] font-bold text-content-secondary">
              {draggedAppt.barber_name || "—"}
              {draggedAppt.appointment_time
                ? ` · ${String(draggedAppt.appointment_time).slice(0, 5)}`
                : ""}
            </p>
          </div>
        ) : null}
      </DragOverlay>
      </DndContext>
    </div>
  );
}

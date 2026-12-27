/**
 * Reception kanban board assembly: stage tabs (mobile) + the four columns
 * inside a dnd-kit context (mouse, long-press touch, and keyboard drag).
 */
import { useRef } from "react";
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
  onOpenPOS,
  activeColumn,
  onColumnChange,
  serverCounts,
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
  onOpenPOS?: (appt: ReceptionAppointment) => void;
  /** Mobile/tablet stage selection (desktop always shows all columns). */
  activeColumn?: BoardColumnKey;
  onColumnChange?: (key: BoardColumnKey) => void;
  /** Server counts per column, so the header can label shown vs total. */
  serverCounts?: Partial<Record<BoardColumnKey, number>>;
}) {
  const { t } = useTranslation("reception");
  const active = activeColumn ?? "waiting";
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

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

  const handleTabKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    const last = COLUMNS.length - 1;
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = index === last ? 0 : index + 1;
    else if (event.key === "ArrowLeft") nextIndex = index === 0 ? last : index - 1;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = last;
    if (nextIndex == null) return;
    event.preventDefault();
    const nextKey = COLUMNS[nextIndex].key;
    onColumnChange?.(nextKey);
    tabRefs.current[nextKey]?.focus();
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
        aria-orientation="horizontal"
        className="flex gap-2 overflow-x-auto pb-1 lg:hidden"
      >
        {COLUMNS.map((col, index) => {
          const isActive = active === col.key;
          return (
            <button
              key={col.key}
              ref={(node) => {
                tabRefs.current[col.key] = node;
              }}
              id={`board-stage-tab-${col.key}`}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-controls="board-stage-panel"
              tabIndex={isActive ? 0 : -1}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              onClick={() => onColumnChange?.(col.key)}
              className={cn(
                "flex h-11 shrink-0 items-center gap-2 rounded-full border px-4 text-xs font-black transition-colors motion-reduce:transition-none",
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
        accessibility={{
          // Documents the real keyboard gesture (Space lift, arrows move,
          // Space drop, Escape cancel) for screen-reader users; the visible
          // shortcut sheet lives in ShortcutsHelp.
          screenReaderInstructions: {
            draggable: t("board.drag_instructions"),
          },
          announcements: {
            onDragStart: ({ active: item }) =>
              t("board.drag_picked", { id: item.id }),
            onDragOver: ({ active: item, over }) =>
              over
                ? t("board.drag_moved", { id: item.id, over: over.id })
                : t("board.drag_out", { id: item.id }),
            onDragEnd: ({ active: item, over }) =>
              over
                ? t("board.drag_dropped", { id: item.id, over: over.id })
                : t("board.drag_cancelled", { id: item.id }),
            onDragCancel: ({ active: item }) =>
              t("board.drag_cancelled", { id: item.id }),
          },
        }}
      >
      {/* Equal tracks: all four stages share the same column width so
          the board reads as one symmetric grid; only the waiting card's
          internal layout differs (horizontal triage rows). */}
      <div
        id="board-stage-panel"
        role="tabpanel"
        aria-labelledby={`board-stage-tab-${active}`}
        className="grid min-h-0 flex-1 grid-cols-1 gap-3 sm:gap-4 lg:grid-cols-4"
      >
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
              serverCount={serverCounts?.[col.key]}
              loading={loading}
              now={now}
              draggingId={draggingId}
              dropCol={dropCol}
              onEdit={onEdit}
              onCancel={onCancel}
              onReassign={onReassign}
              onUpdateStatus={onUpdateStatus}
              onOpenDetails={onOpenDetails}
              onOpenPOS={onOpenPOS}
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

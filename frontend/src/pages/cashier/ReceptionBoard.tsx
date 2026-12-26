import { useCallback, useMemo, useState } from "react";
import type { CSSProperties } from "react";
import { toast } from "react-hot-toast";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { PageShell } from "@/components/shared/PageShell";
import { showUndoToast } from "@/lib/core/undoToast";
import {
  useEmployees,
  useUpdateAppointmentStatus,
  useAssignBarber,
} from "@/hooks/useAppointments";
import {
  COLUMNS,
  useReceptionBoard,
  useReceptionBoardData,
  useFastClientForm,
  ReceptionHeader,
  ReceptionKpis,
  ReceptionToolbar,
  DonePanel,
  ReceptionKanbanBoard,
  FastClientDialog,
  ReceptionActionDialogs,
  ReceptionDetailsDrawer,
} from "@/features/reception";
import type {
  BarberOption,
  BoardColumnKey,
  BoardStageKey,
  ReceptionAppointment,
} from "@/features/reception/types";

/** Local (salon-device) today as YYYY-MM-DD for the board date picker. */
function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
    now.getDate(),
  ).padStart(2, "0")}`;
}

/**
 * Reception board page — composition only.
 *
 * Data/socket/polling: useReceptionBoardData. Fast-client form:
 * useFastClientForm. Filtering/grouping: useReceptionBoard. This file keeps
 * only dialog state and the status-change handlers (with undo).
 */
export default function ReceptionBoard() {
  const { t } = useTranslation("reception");
  const navigate = useNavigate();
  const [boardDate, setBoardDate] = useState<string>(todayIso);
  const [activeColumn, setActiveColumn] = useState<BoardColumnKey>("waiting");
  const [assigningAppt, setAssigningAppt] = useState<ReceptionAppointment | null>(null);
  const [cancelAppt, setCancelAppt] = useState<ReceptionAppointment | null>(null);
  const [detailsAppt, setDetailsAppt] = useState<ReceptionAppointment | null>(null);

  const {
    counts,
    appointments,
    walkInQueue,
    isFetching,
    loading,
    errorMessage,
    updatedAt,
    connected,
    refresh,
  } = useReceptionBoardData(boardDate);

  const fastClient = useFastClientForm();

  const { data: barbersRaw = [] } = useEmployees();
  // Unnamed roster rows cannot label a picker or a card; keep one filtered
  // list for the toolbar, fast-client and reassign dialogs alike.
  const barbers = useMemo<BarberOption[]>(
    () =>
      (barbersRaw as BarberOption[]).filter(
        (b) => typeof b.display_name === "string" && b.display_name.trim(),
      ),
    [barbersRaw],
  );

  const statusMutation = useUpdateAppointmentStatus();
  const assignMutation = useAssignBarber();

  const {
    searchTerm,
    setSearchTerm,
    barberFilter,
    setBarberFilter,
    showDone,
    setShowDone,
    draggingId,
    setDraggingId,
    dropCol,
    setDropCol,
    now,
    waitingList,
    inServiceList,
    reviewList,
    atCashierList,
    doneList,
    kpis,
  } = useReceptionBoard(appointments);

  // Prefer the server counts (single source with the columns) over the
  // client-side recount; fall back to the hook's derivation while loading.
  const kpisDisplay = useMemo(() => {
    if (!counts) return kpis;
    return {
      total: counts.total,
      waiting: counts.waiting,
      inService: counts.in_service,
      cashier: counts.cashier,
      done: counts.done,
      revenue: counts.done_estimated_total,
    };
  }, [counts, kpis]);

  const handleEdit = useCallback(
    (appt: ReceptionAppointment) => {
      navigate("/appointments?view=list", { state: { editAppointmentId: appt.id } });
    },
    [navigate],
  );

  const handleUpdateStatus = useCallback(
    async (apptId: number, newStatus: string) => {
      const previous = appointments.find((a) => Number(a.id) === Number(apptId));
      const previousStatus = previous
        ? String(previous.status || "").toLowerCase()
        : "";
      try {
        await statusMutation.mutateAsync({ id: apptId, status: newStatus });
        if (previousStatus && previousStatus !== String(newStatus).toLowerCase()) {
          showUndoToast(t("board.refresh"), async () => {
            try {
              await statusMutation.mutateAsync({
                id: apptId,
                status: previousStatus,
              });
            } catch {
              toast.error(t("board.error_message"));
            }
          });
        } else {
          toast.success(t("board.refresh"));
        }
        setDetailsAppt(null);
      } catch (error) {
        const apiErr = error as { response?: { data?: { detail?: unknown } } };
        toast.error(
          (apiErr?.response?.data?.detail as string) || t("board.error_message"),
        );
      }
    },
    [appointments, statusMutation, t],
  );

  const handleDrop = useCallback(
    (apptId: string, columnKey: string) => {
      setDropCol(null);
      setDraggingId(null);
      if (!apptId) return;
      const col = COLUMNS.find((c) => c.key === columnKey);
      if (!col) return;
      handleUpdateStatus(Number(apptId), col.targetStatus);
    },
    [handleUpdateStatus, setDropCol, setDraggingId],
  );

  const handleReassignBarber = async (apptId: number, barberId: number | string) => {
    try {
      await assignMutation.mutateAsync({
        appointmentId: apptId,
        employeeId: Number(barberId),
      });
      toast.success(t("board.reassigned_success"));
      setAssigningAppt(null);
    } catch {
      toast.error(t("board.reassigned_failed"));
    }
  };

  const confirmCancel = async () => {
    if (!cancelAppt) return;
    try {
      await statusMutation.mutateAsync({
        id: cancelAppt.id,
        status: "cancelled",
      });
      toast.success(t("board.cancelled_success"));
      setCancelAppt(null);
    } catch {
      toast.error(t("board.cancelled_failed"));
    }
  };

  const handleSelectStage = useCallback(
    (stage: BoardStageKey) => {
      if (stage === "done") {
        setShowDone(true);
        requestAnimationFrame(() =>
          document
            .getElementById("done-panel")
            ?.scrollIntoView({ behavior: "smooth", block: "nearest" }),
        );
        return;
      }
      setActiveColumn(stage);
      document
        .getElementById(`board-col-${stage}`)
        ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    },
    [setShowDone],
  );

  const columnLists = {
    waiting: waitingList,
    in_service: inServiceList,
    review: reviewList,
    cashier: atCashierList,
  };

  // ---- Error UI ----
  if (errorMessage) {
    return (
      <PageShell className="relative">
        <ReceptionHeader
          connected={connected}
          appointmentsFetching={false}
          onRefresh={refresh}
          onNewClient={() => fastClient.setOpen(true)}
          updatedAt={updatedAt}
        />
        <div className="flex flex-col items-center justify-center min-h-[60vh] text-center p-6 sm:p-12">
          <div className="w-16 h-16 rounded-full bg-danger-bg flex items-center justify-center mx-auto mb-4">
            <span className="text-3xl">⚠️</span>
          </div>
          <h2 className="text-xl font-black text-content mb-2">{t("board.error_title")}</h2>
          <p className="text-content-secondary mb-6 max-w-sm">{t("board.error_message")}</p>
          <button
            onClick={refresh}
            className="px-6 py-3 rounded-xl font-black bg-accent text-white hover:bg-accent-strong transition-all shadow-lg shadow-accent/20"
          >
            {t("board.error_retry")}
          </button>
        </div>
      </PageShell>
    );
  }

  // Tighter section rhythm than the app default so the taller board
  // (and its cards) get the vertical space instead of the gaps.
  return (
    <PageShell
      fixed
      className="relative"
      style={{ "--density-section-gap": "1rem" } as CSSProperties}
    >
      <ReceptionHeader
        connected={connected}
        appointmentsFetching={isFetching}
        onRefresh={refresh}
        onNewClient={() => fastClient.setOpen(true)}
        updatedAt={updatedAt}
      />

      <ReceptionKpis kpis={kpisDisplay} onSelectStage={handleSelectStage} />

      {walkInQueue.length > 0 && (
        <section
          aria-label={t("board.walkin_title", { count: walkInQueue.length })}
          className="rounded-2xl border border-line/60 bg-raised p-3 shadow-sm"
        >
          <h3 className="mb-2 text-xs font-black text-content">
            {t("board.walkin_title", { count: walkInQueue.length })}
          </h3>
          <div className="flex flex-wrap gap-2">
            {walkInQueue.map((entry) => (
              <span
                key={entry.id}
                className="inline-flex items-center gap-2 rounded-xl border border-line/50 bg-sunken px-2.5 py-1.5 text-[11px] font-bold text-content-secondary"
              >
                <span className="font-black tabular-nums text-content" dir="ltr">
                  {entry.ticket_no}
                </span>
                <span className="text-content">{entry.customer_name || "—"}</span>
                {entry.service_name && <span>· {entry.service_name}</span>}
                <span className="text-accent">
                  {t(`board.queue_${entry.status}`, { defaultValue: entry.status })}
                </span>
              </span>
            ))}
          </div>
        </section>
      )}

      <ReceptionToolbar
        searchTerm={searchTerm}
        onSearchChange={setSearchTerm}
        barberFilter={barberFilter}
        onBarberFilter={setBarberFilter}
        barbers={barbers}
        showDone={showDone}
        onToggleDone={() => setShowDone((v) => !v)}
        doneCount={doneList.length}
        boardDate={boardDate}
        onDateChange={setBoardDate}
      />

      {/* ── KANBAN BOARD ── */}
      <ReceptionKanbanBoard
        columnLists={columnLists}
        loading={loading}
        now={now}
        draggingId={draggingId}
        setDraggingId={setDraggingId}
        dropCol={dropCol}
        setDropCol={setDropCol}
        onDrop={handleDrop}
        onEdit={handleEdit}
        onCancel={setCancelAppt}
        onReassign={setAssigningAppt}
        onUpdateStatus={handleUpdateStatus}
        onOpenDetails={setDetailsAppt}
        activeColumn={activeColumn}
        onColumnChange={setActiveColumn}
      />

      <DonePanel show={showDone} list={doneList} revenue={kpisDisplay.revenue} />

      {/* ── MODALS ── */}
      <FastClientDialog
        open={fastClient.open}
        onOpenChange={fastClient.setOpen}
        fastClientData={fastClient.data}
        setFastClientData={fastClient.setData}
        foundCustomer={fastClient.foundCustomer}
        isSearchingCustomer={fastClient.isSearchingCustomer}
        activeCategory={fastClient.activeCategory}
        setActiveCategory={fastClient.setActiveCategory}
        categories={fastClient.categories}
        filteredServices={fastClient.filteredServices}
        toggleService={fastClient.toggleService}
        totalPrice={fastClient.totalPrice}
        totalDuration={fastClient.totalDuration}
        barbers={barbers}
        appointmentTime={fastClient.data.appointmentTime}
        onTimeChange={fastClient.handleTimeChange}
        onSubmit={fastClient.handleSubmit}
        saving={fastClient.saving}
        t={t}
      />

      <ReceptionActionDialogs
        assigningAppt={assigningAppt}
        setAssigningAppt={setAssigningAppt}
        barbers={barbers}
        onReassignBarber={handleReassignBarber}
        cancelAppt={cancelAppt}
        setCancelAppt={setCancelAppt}
        onConfirmCancel={confirmCancel}
        t={t}
      />

      <ReceptionDetailsDrawer
        appt={detailsAppt}
        now={now}
        onClose={() => setDetailsAppt(null)}
        onEdit={handleEdit}
        onCancel={(appt) => {
          setDetailsAppt(null);
          setCancelAppt(appt);
        }}
        onReassign={(appt) => {
          setDetailsAppt(null);
          setAssigningAppt(appt);
        }}
        onUpdateStatus={handleUpdateStatus}
      />
    </PageShell>
  );
}

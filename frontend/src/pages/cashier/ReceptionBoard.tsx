import { useCallback, useMemo, useState } from "react";
import type { CSSProperties } from "react";
import { toast } from "react-hot-toast";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { PageShell } from "@/components/shared/PageShell";
import InlineNotice from "@/components/shared/InlineNotice";
import { showUndoToast } from "@/lib/core/undoToast";
import { getApiErrorMessage } from "@/lib/core/utils";
import { getToday } from "@/lib/format/date";
import { useAuth } from "@/context/AuthContext";
import { canAssignBarber, canMoveTo } from "@/features/reception/utils/actionGuard";
import { isServiceProviderJobTitle } from "@/features/hr/utils/helpers";
import {
  useEmployees,
  useUpdateAppointmentStatus,
  useAssignBarber,
  useServices,
} from "@/hooks/useAppointments";
import {
  CLOSING_STATUSES,
  COLUMNS,
  useReceptionBoard,
  useReceptionBoardData,
  ReceptionHeader,
  ReceptionKpis,
  ReceptionToolbar,
  DonePanel,
  ReceptionKanbanBoard,
  ReceptionActionDialogs,
  ReceptionDetailsDrawer,
  WalkInQueuePanel,
  WalkInTicketDialog,
} from "@/features/reception";
import type {
  BarberOption,
  BoardColumnKey,
  BoardStageKey,
  ReceptionAppointment,
  ServiceOption,
  WalkInQueueEntry,
} from "@/features/reception/types";
import {
  assignWalkInTicket,
  callWalkInTicket,
  cancelWalkInTicket,
  convertWalkInTicket,
  createWalkInTicket,
  startWalkInService,
} from "@/features/reception/api";
import type { WalkInTicketPayload } from "@/features/reception/api";

/**
 * Reception board page — composition only.
 *
 * Data/socket/polling: useReceptionBoardData. Walk-in entry: the queue ticket
 * dialog (the single walk-in front door; the old fast-client form duplicated
 * it and bypassed the queue). Filtering/grouping: useReceptionBoard. This file
 * keeps only dialog state and the status-change handlers (with undo).
 */
export default function ReceptionBoard() {
  const { t } = useTranslation("reception");
  const { user } = useAuth();
  const navigate = useNavigate();
  // Salon-clock today, not the browser's UTC date: a device on another
  // timezone must open the same day the server books (REC-19).
  const [boardDate, setBoardDate] = useState<string>(getToday);
  const [activeColumn, setActiveColumn] = useState<BoardColumnKey>("waiting");
  const [assigningAppt, setAssigningAppt] = useState<ReceptionAppointment | null>(null);
  const [cancelAppt, setCancelAppt] = useState<ReceptionAppointment | null>(null);
  const [detailsAppt, setDetailsAppt] = useState<ReceptionAppointment | null>(null);

  const {
    boardData,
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

  const { data: barbersRaw = [] } = useEmployees();
  // Unnamed roster rows cannot label a picker or a card, and non-provider
  // staff can no longer be assigned by the server: keep one filtered list
  // for the toolbar, queue and reassign dialogs alike (REC-10).
  const barbers = useMemo<BarberOption[]>(
    () =>
      (
        barbersRaw as unknown as Array<
          BarberOption & { displayName?: string | null; jobTitle?: string | null }
        >
      )
        .map((b) => ({
          ...b,
          display_name: b.display_name ?? b.displayName ?? null,
          job_title: b.job_title ?? b.jobTitle ?? null,
        }))
        .filter(
          (b) => typeof b.display_name === "string" && b.display_name.trim(),
        )
        .filter((b) => !b.job_title || isServiceProviderJobTitle(b.job_title)),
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

  // Column headers show the filtered list; the server count rides alongside
  // only when a filter hides rows, so "3 / 8" is never mistaken for a total
  // that disagrees with the KPI strip (REC-22).
  const serverCounts = useMemo(
    () =>
      counts
        ? {
            waiting: counts.waiting,
            in_service: counts.in_service,
            review: counts.review,
            cashier: counts.cashier,
          }
        : undefined,
    [counts],
  );

  // Done panel revenue follows the done list it renders (the server total
  // described the unfiltered day while the list was filtered).
  const doneRevenue = useMemo(
    () =>
      doneList.reduce(
        (sum, item) => sum + Number(item.total_estimated_price || 0),
        0,
      ),
    [doneList],
  );

  const hasCachedBoard =
    Boolean(boardData) || appointments.length > 0 || walkInQueue.length > 0;

  const handleEdit = useCallback(
    (appt: ReceptionAppointment) => {
      navigate("/appointments?view=list", { state: { editAppointmentId: appt.id } });
    },
    [navigate],
  );

  // Hand the appointment to the till: POS reads `bookingId` from location
  // state (lib/navigation handoff contract) and preloads the cart. Issuing an
  // invoice from the board itself would skip payment, discounts, shift and
  // printing, so the board only opens the POS surface.
  const handleOpenPOS = useCallback(
    (appt: ReceptionAppointment) => {
      setDetailsAppt(null);
      navigate("/pos", {
        state: {
          bookingId: appt.id,
          customerId: appt.customer_id,
          barberId: appt.barber_id,
          services: appt.services,
        },
      });
    },
    [navigate],
  );

  const handleUpdateStatus = useCallback(
    async (apptId: number, newStatus: string) => {
      // One request at a time: a rapid double click must not fire twice.
      if (statusMutation.isPending) return;
      const previous = appointments.find((a) => Number(a.id) === Number(apptId));
      const previousStatus = previous
        ? String(previous.status || "").toLowerCase()
        : "";
      try {
        await statusMutation.mutateAsync({
          id: apptId,
          status: newStatus,
          // The version the board rendered: a concurrent edit of the same
          // appointment becomes a 409 instead of silently overwriting it.
          version: previous?.version,
        });
        const nextStatus = String(newStatus).toLowerCase();
        // Undo is only promised when the reverse move is guaranteed to be
        // accepted: from open states the transition table allows any status,
        // but a closing move (finished/released) is one-way. Showing Undo
        // there was a toast that could only fail (REC-02).
        if (
          previousStatus &&
          previousStatus !== nextStatus &&
          !CLOSING_STATUSES.has(nextStatus)
        ) {
          showUndoToast(t("board.status_updated_undo"), async () => {
            try {
              await statusMutation.mutateAsync({
                id: apptId,
                status: previousStatus,
              });
            } catch {
              toast.error(t("board.status_failed"));
            }
          });
        } else {
          toast.success(t("board.status_updated"));
        }
        setDetailsAppt(null);
      } catch (error) {
        toast.error(getApiErrorMessage(error, t("board.status_failed")));
        // A version conflict means this screen is stale: reload so the next
        // attempt carries the current version.
        if ((error as { code?: string })?.code === "APPOINTMENT_VERSION_CONFLICT") {
          refresh();
        }
      }
    },
    [appointments, statusMutation, t, refresh],
  );

  const handleDrop = useCallback(
    (apptId: string, columnKey: string) => {
      setDropCol(null);
      setDraggingId(null);
      if (!apptId) return;
      const col = COLUMNS.find((c) => c.key === columnKey);
      if (!col) return;
      const appt = appointments.find((a) => Number(a.id) === Number(apptId));
      // Same guards the card/menu use: a drop the server would refuse is
      // refused here with a reason, instead of a 403/409 toast after the fact.
      if (appt && !canMoveTo(user?.role, appt.status, col.targetStatus)) {
        toast.error(t("board.move_blocked"));
        return;
      }
      handleUpdateStatus(Number(apptId), col.targetStatus);
    },
    [appointments, handleUpdateStatus, setDropCol, setDraggingId, t, user?.role],
  );

  const handleReassignBarber = async (apptId: number, barberId: number | string) => {
    if (assignMutation.isPending) return;
    try {
      await assignMutation.mutateAsync({
        appointmentId: apptId,
        employeeId: Number(barberId),
        version: assigningAppt?.version,
      });
      toast.success(t("board.reassigned_success"));
      setAssigningAppt(null);
    } catch (error) {
      toast.error(getApiErrorMessage(error, t("board.reassigned_failed")));
      if ((error as { code?: string })?.code === "APPOINTMENT_VERSION_CONFLICT") {
        refresh();
      }
    }
  };

  const confirmCancel = async () => {
    if (!cancelAppt || statusMutation.isPending) return;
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
      const reduceMotion =
        typeof window !== "undefined" &&
        window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      const behavior: ScrollBehavior = reduceMotion ? "auto" : "smooth";
      if (stage === "done") {
        setShowDone(true);
        requestAnimationFrame(() =>
          document
            .getElementById("done-panel")
            ?.scrollIntoView({ behavior, block: "nearest" }),
        );
        return;
      }
      setActiveColumn(stage);
      document
        .getElementById(`board-col-${stage}`)
        ?.scrollIntoView({ behavior, block: "nearest" });
    },
    [setShowDone],
  );

  const [walkInBusyId, setWalkInBusyId] = useState<number | null>(null);
  const [ticketOpen, setTicketOpen] = useState(false);
  const [ticketSaving, setTicketSaving] = useState(false);
  const { data: services = [] } = useServices();

  const runWalkInAction = useCallback(
    async (entryId: number, action: () => Promise<unknown>, successKey: string) => {
      setWalkInBusyId(entryId);
      try {
        await action();
        toast.success(t(successKey));
        refresh();
      } catch (error) {
        toast.error(getApiErrorMessage(error, t("board.walkin_failed")));
      } finally {
        setWalkInBusyId(null);
      }
    },
    [refresh, t],
  );

  const handleWalkInCall = useCallback(
    (entry: WalkInQueueEntry) => {
      void runWalkInAction(
        entry.id,
        () => callWalkInTicket(entry.id),
        "board.walkin_called",
      );
    },
    [runWalkInAction],
  );

  const handleWalkInAssign = useCallback(
    (entry: WalkInQueueEntry, barberId: number) => {
      void runWalkInAction(
        entry.id,
        () => assignWalkInTicket(entry.id, barberId),
        "board.walkin_assigned",
      );
    },
    [runWalkInAction],
  );

  const handleWalkInStart = useCallback(
    (entry: WalkInQueueEntry) => {
      void runWalkInAction(
        entry.id,
        () => startWalkInService(entry.id),
        "board.walkin_started",
      );
    },
    [runWalkInAction],
  );

  const handleWalkInConvert = useCallback(
    (entry: WalkInQueueEntry) => {
      void runWalkInAction(
        entry.id,
        () => convertWalkInTicket(entry.id),
        "board.walkin_converted",
      );
    },
    [runWalkInAction],
  );

  const handleWalkInCancel = useCallback(
    (entry: WalkInQueueEntry) => {
      void runWalkInAction(
        entry.id,
        () => cancelWalkInTicket(entry.id),
        "board.walkin_cancelled",
      );
    },
    [runWalkInAction],
  );

  const handleCreateTicket = useCallback(
    async (payload: WalkInTicketPayload) => {
      setTicketSaving(true);
      try {
        await createWalkInTicket(payload);
        toast.success(t("board.walkin_created"));
        setTicketOpen(false);
        refresh();
      } catch (error) {
        toast.error(getApiErrorMessage(error, t("board.walkin_failed")));
      } finally {
        setTicketSaving(false);
      }
    },
    [refresh, t],
  );

  const columnLists = {
    waiting: waitingList,
    in_service: inServiceList,
    review: reviewList,
    cashier: atCashierList,
  };

  // ---- Error UI ----
  // A transient query error with cached rows must not wipe the board: keep
  // the last good data on screen and surface a retry banner instead (REC-08).
  if (errorMessage && !hasCachedBoard) {
    return (
      <PageShell className="relative">
        <ReceptionHeader
          connected={connected}
          appointmentsFetching={false}
          onRefresh={refresh}
          onNewTicket={() => setTicketOpen(true)}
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
        onNewTicket={() => setTicketOpen(true)}
        updatedAt={updatedAt}
      />

      {errorMessage && (
        <InlineNotice tone="error">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0">
              {t("board.stale_banner")}
            </span>
            <button
              type="button"
              onClick={refresh}
              className="h-9 shrink-0 rounded-lg border border-danger/30 bg-raised px-3 text-label-sm font-black text-danger transition-colors hover:bg-danger/10"
            >
              {t("board.error_retry")}
            </button>
          </div>
        </InlineNotice>
      )}

      <ReceptionKpis kpis={kpisDisplay} onSelectStage={handleSelectStage} />
      <WalkInQueuePanel
        entries={walkInQueue}
        barbers={barbers}
        canManage={canAssignBarber(user?.role)}
        busyId={walkInBusyId}
        onCall={handleWalkInCall}
        onAssign={handleWalkInAssign}
        onStart={handleWalkInStart}
        onConvert={handleWalkInConvert}
        onCancel={handleWalkInCancel}
      />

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
        onOpenPOS={handleOpenPOS}
        activeColumn={activeColumn}
        onColumnChange={setActiveColumn}
        serverCounts={serverCounts}
      />

      <DonePanel show={showDone} list={doneList} revenue={doneRevenue} />

      {/* ── MODALS ── */}
      <ReceptionActionDialogs
        assigningAppt={assigningAppt}
        setAssigningAppt={setAssigningAppt}
        barbers={barbers}
        onReassignBarber={handleReassignBarber}
        cancelAppt={cancelAppt}
        setCancelAppt={setCancelAppt}
        onConfirmCancel={confirmCancel}
        assigning={assignMutation.isPending}
        cancelling={statusMutation.isPending}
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
        onOpenPOS={handleOpenPOS}
      />

      <WalkInTicketDialog
        open={ticketOpen}
        onOpenChange={setTicketOpen}
        barbers={barbers}
        services={services as ServiceOption[]}
        onSubmit={(payload) => void handleCreateTicket(payload)}
        saving={ticketSaving}
      />
    </PageShell>
  );
}

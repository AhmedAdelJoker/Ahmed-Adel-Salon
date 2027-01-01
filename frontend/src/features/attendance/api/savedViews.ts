import api from "@/services/api";
import type {
  AttendanceArea,
  AttendanceViewMode,
  SavedAttendanceView,
} from "@/features/attendance/types";

/**
 * Server-side attendance saved views (`/saved-views`, kind `attendance`).
 *
 * One row per (user, kind, name): a view saved on the back-office PC is
 * there on any other device the same user signs in from. The payload is
 * the command-bar snapshot; mapping lives here, once (mirrors the HR
 * roster client). The command bar falls back to localStorage when the
 * server is unreachable.
 */

export const ATTENDANCE_SAVED_VIEWS_KIND = "attendance";

const AREAS: AttendanceArea[] = ["today", "records", "leaves", "financial"];
const SUBS: AttendanceViewMode[] = [
  "today",
  "register",
  "leaves",
  "calendar",
  "analytics",
  "penalties",
  "archive",
];

type SavedViewRow = {
  id: number | string;
  name?: string;
  payload?: Record<string, unknown>;
};

function mapRow(row: SavedViewRow): SavedAttendanceView {
  const p = (row.payload ?? {}) as Record<string, unknown>;
  return {
    id: row.id,
    name: String(row.name ?? ""),
    area: AREAS.includes(p.area as AttendanceArea)
      ? (p.area as AttendanceArea)
      : "today",
    sub: SUBS.includes(p.sub as AttendanceViewMode)
      ? (p.sub as AttendanceViewMode)
      : undefined,
    startDate: typeof p.startDate === "string" ? p.startDate : "",
    endDate: typeof p.endDate === "string" ? p.endDate : "",
    searchTerm: typeof p.searchTerm === "string" ? p.searchTerm : "",
  };
}

function toPayload(view: Omit<SavedAttendanceView, "id">) {
  return {
    area: view.area,
    sub: view.sub,
    startDate: view.startDate,
    endDate: view.endDate,
    searchTerm: view.searchTerm,
  };
}

export async function listAttendanceSavedViews(): Promise<SavedAttendanceView[]> {
  const response = await api.get("/saved-views", {
    params: { kind: ATTENDANCE_SAVED_VIEWS_KIND },
  });
  const rows = Array.isArray(response.data) ? response.data : [];
  return rows.map((row) => mapRow(row as SavedViewRow));
}

export async function createAttendanceSavedView(
  view: Omit<SavedAttendanceView, "id">,
): Promise<SavedAttendanceView> {
  const response = await api.post("/saved-views", {
    kind: ATTENDANCE_SAVED_VIEWS_KIND,
    name: view.name,
    payload: toPayload(view),
  });
  return mapRow(response.data as SavedViewRow);
}

export async function updateAttendanceSavedView(
  id: string | number,
  view: Omit<SavedAttendanceView, "id">,
): Promise<SavedAttendanceView> {
  const response = await api.put(`/saved-views/${id}`, {
    payload: toPayload(view),
  });
  return mapRow(response.data as SavedViewRow);
}

export async function deleteAttendanceSavedView(
  id: string | number,
): Promise<void> {
  await api.delete(`/saved-views/${id}`);
}

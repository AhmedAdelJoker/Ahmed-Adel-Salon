import api from "@/services/api";
import type { SavedView } from "@/features/hr/types";

/**
 * Server-side saved views (`/saved-views`, kind `hr_roster`).
 *
 * One row per (user, kind, name) on the server, so the roster filters a
 * manager saved on the back-office PC are there on the phone browser too.
 * The payload is the same snapshot shape the localStorage version used —
 * the backend stores it opaquely; mapping lives here, once.
 */

export const HR_SAVED_VIEWS_KIND = "hr_roster";

type SavedViewRow = {
  id: number | string;
  name?: string;
  payload?: Record<string, unknown>;
};

function mapRow(row: SavedViewRow): SavedView {
  const p = (row.payload ?? {}) as Record<string, unknown>;
  return {
    id: String(row.id),
    name: String(row.name ?? ""),
    q: typeof p.q === "string" ? p.q : "",
    status:
      p.status === "active" || p.status === "suspended" ? p.status : "all",
    jobTitle: typeof p.jobTitle === "string" ? p.jobTitle : "",
    view: p.view === "cards" ? "cards" : "table",
    department: typeof p.department === "string" ? p.department : "",
    contractSoonOnly: Boolean(p.contractSoonOnly),
    documentState: typeof p.documentState === "string" ? p.documentState : "",
  };
}

type SavedViewSnapshot = Omit<SavedView, "id" | "name">;

export async function listHrSavedViews(): Promise<SavedView[]> {
  const response = await api.get("/saved-views", {
    params: { kind: HR_SAVED_VIEWS_KIND },
  });
  const rows = Array.isArray(response.data) ? response.data : [];
  return rows.map((row) => mapRow(row as SavedViewRow));
}

export async function createHrSavedView(
  name: string,
  snapshot: SavedViewSnapshot,
): Promise<SavedView> {
  const response = await api.post("/saved-views", {
    kind: HR_SAVED_VIEWS_KIND,
    name,
    payload: snapshot,
  });
  return mapRow(response.data as SavedViewRow);
}

export async function updateHrSavedView(
  id: string | number,
  snapshot: SavedViewSnapshot,
): Promise<SavedView> {
  const response = await api.put(`/saved-views/${id}`, { payload: snapshot });
  return mapRow(response.data as SavedViewRow);
}

export async function deleteHrSavedView(id: string | number): Promise<void> {
  await api.delete(`/saved-views/${id}`);
}

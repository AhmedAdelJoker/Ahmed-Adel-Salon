import api from "@/services/api";

/**
 * Generic saved-views API (`/saved-views`).
 *
 * One server store serves every page that wants named snapshots (reports,
 * invoices, bookings, customers, cashbox, payroll, dashboards, financial
 * report, HR roster...). Each caller supplies its own `kind`, an optional
 * payload normaliser, and keeps its own UI and vocabulary.
 *
 * The wire format is exactly what the endpoints already accept:
 * `GET /saved-views?kind=`, `POST {kind, name, payload}`, `PUT /:id {payload}`,
 * `DELETE /:id`.
 */
export interface SavedViewRow<P = Record<string, unknown>> {
  id: string;
  name: string;
  payload: P;
}

export interface SavedViewsApi<P> {
  kind: string;
  list(): Promise<SavedViewRow<P>[]>;
  create(name: string, payload: P): Promise<SavedViewRow<P>>;
  update(id: string | number, payload: P): Promise<SavedViewRow<P>>;
  remove(id: string | number): Promise<void>;
}

interface RawSavedViewRow {
  id: number | string;
  name?: string;
  payload?: Record<string, unknown>;
}

export function createSavedViewsApi<P = Record<string, unknown>>(config: {
  kind: string;
  /** Normalise a stored payload (defaults, guards) — identity when omitted. */
  parsePayload?: (raw: Record<string, unknown>) => P;
  /** Shape written to the server — identity when omitted. */
  toPayload?: (payload: P) => Record<string, unknown>;
}): SavedViewsApi<P> {
  const { kind, parsePayload, toPayload } = config;
  const toServer = toPayload ?? ((payload: P) => payload as Record<string, unknown>);
  const fromServer = parsePayload ?? ((raw: Record<string, unknown>) => raw as P);
  const mapRow = (row: RawSavedViewRow): SavedViewRow<P> => ({
    id: String(row.id),
    name: String(row.name ?? ""),
    payload: fromServer(row.payload ?? {}),
  });

  return {
    kind,
    async list() {
      const response = await api.get("/saved-views", { params: { kind } });
      const rows = Array.isArray(response.data) ? response.data : [];
      return rows.map((row) => mapRow(row as RawSavedViewRow));
    },
    async create(name, payload) {
      const response = await api.post("/saved-views", {
        kind,
        name,
        payload: toServer(payload),
      });
      return mapRow(response.data as RawSavedViewRow);
    },
    async update(id, payload) {
      const response = await api.put(`/saved-views/${id}`, { payload: toServer(payload) });
      return mapRow(response.data as RawSavedViewRow);
    },
    async remove(id) {
      await api.delete(`/saved-views/${id}`);
    },
  };
}

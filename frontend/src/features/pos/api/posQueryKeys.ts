/**
 * React Query keys for the till.
 *
 * The ["pos", ...] prefix matters: the socket layer already invalidates
 * ["pos"] on appointment_ready_for_payment / appointment_status_changed, so
 * a prefix here means the ready-queue refetches live without extra wiring.
 * The shift key uses ["pos-shifts", ...] for the same reason (shift_closed
 * invalidates that prefix).
 */
export const posQueryKeys = {
  catalogCore: () => ["pos", "catalog", "core"] as const,
  catalogProducts: () => ["pos", "catalog", "products"] as const,
  catalogOffers: () => ["pos", "catalog", "offers"] as const,
  catalogSearch: (mode: string, category: string, query: string) =>
    ["pos", "catalog", "search", mode, category, query] as const,
  readyAppointments: () => ["pos", "ready-appointments"] as const,
  currentShift: () => ["pos-shifts", "current"] as const,
} as const;

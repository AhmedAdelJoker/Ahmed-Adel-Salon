/**
 * Optimistic cache patching for appointment lists.
 *
 * `patchAppointmentInCacheData` is pure: it maps one appointment inside
 * whatever shape a React Query entry under ["appointments"] holds — an
 * array (the date-range lists both surfaces read) or a single detail object
 * (["appointments", id]) — and returns the SAME reference when nothing
 * matched, so untouched entries don't trigger re-renders.
 */
export function patchAppointmentInCacheData(
  data: unknown,
  appointmentId: string | number,
  patch: Record<string, unknown>,
): unknown {
  if (Array.isArray(data)) {
    let changed = false;
    const next = data.map((item) => {
      if (
        item &&
        typeof item === "object" &&
        String((item as { id?: unknown }).id) === String(appointmentId)
      ) {
        changed = true;
        return { ...(item as Record<string, unknown>), ...patch };
      }
      return item;
    });
    return changed ? next : data;
  }

  if (
    data &&
    typeof data === "object" &&
    "id" in (data as Record<string, unknown>) &&
    String((data as { id?: unknown }).id) === String(appointmentId)
  ) {
    return { ...(data as Record<string, unknown>), ...patch };
  }

  return data;
}

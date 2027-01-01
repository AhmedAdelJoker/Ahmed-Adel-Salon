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

/**
 * Read one appointment's optimistic-locking version out of a cache entry
 * (list or detail shape). Used by drag-and-drop, which knows only the
 * appointment id, to send the version the server last handed us.
 */
export function findAppointmentVersion(
  data: unknown,
  appointmentId: string | number,
): number | undefined {
  const match = (item: unknown): number | undefined => {
    if (item && typeof item === "object") {
      const record = item as Record<string, unknown>;
      if (
        String(record.id) === String(appointmentId) &&
        typeof record.version === "number"
      ) {
        return record.version;
      }
    }
    return undefined;
  };
  if (Array.isArray(data)) {
    for (const item of data) {
      const version = match(item);
      if (version !== undefined) return version;
    }
    return undefined;
  }
  return match(data);
}

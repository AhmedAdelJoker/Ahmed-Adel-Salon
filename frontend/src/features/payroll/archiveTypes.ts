/**
 * One payroll-archive row as the API returns it.
 *
 * Loosely typed on purpose: the archive table reads many optional snapshot
 * fields (employee name, period, net, status, method, dates, locks) and
 * defensive `String()`/`Number()` conversions guard every read.
 */
export type ArchiveRow = Record<string, unknown>;

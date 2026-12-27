/**
 * HR domain types.
 */
export type HrStats = {
  total: number;
  active: number;
  /** Administratively suspended (displayed with the on-leave badge).
   *  Counted from employee status — never from approved leave requests
   *  (see onLeaveToday below). */
  suspended: number;
  /** People who left. The team list hides them; the archive page is them. */
  resigned: number;
  barbers: number;
  assistants: number;
  /** Approved leave / time off covering the salon's today. */
  onLeaveToday?: number;
  /** Active contracts ending within the next 30 days. */
  contractsExpiring30?: number;
  /** Documents past expiry belonging to people still on the roster. */
  documentsExpired?: number;
};

/**
 * The board's one filter. `all` is "everyone still on the roster", which is
 * not the same as "no filter": leavers are never part of the team list.
 */
export type HrStatusFilter = "all" | "active" | "suspended";

export type HrViewMode = "cards" | "table";

/** One row of `GET /employees/{id}/activity` (the audit trail, newest first). */
export type EmployeeActivityItem = {
  id: number;
  action: string;
  actor: string | null;
  at: string | null;
};

/** One row of `GET /employees/{id}/contracts` (effective-dated history). */
export type EmployeeContractRecord = {
  id: number;
  contractType: string;
  startDate: string;
  endDate: string | null;
  status: string;
  createdById: number | null;
};

/** One row of `GET /employees/{id}/compensations`. Money arrives as strings. */
export type EmployeeCompensationRecord = {
  id: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  baseSalary: string;
  commissionRate: string;
  fixedBonus: string;
  approvedById: number | null;
};

/** A named roster filter set the owner can re-apply in one click. */
export type SavedView = {
  id: string;
  name: string;
  q: string;
  status: HrStatusFilter;
  jobTitle: string;
  view: HrViewMode;
  department?: string;
  contractSoonOnly?: boolean;
  documentState?: string;
};

/** One row of `GET /employees/{id}/onboarding`. */
export type OnboardingStepRecord = {
  id: number;
  stepKey: string;
  titleAr: string;
  titleEn: string;
  position: number;
  status: string;
  completedAt: string | null;
  completedById: number | null;
};

/**
 * One row of `GET /employees/onboarding-summary` (F-08): onboarding progress
 * for a recent hire — newest hire first, max 25 rows.
 *
 * ⚠️ Deliberately snake_case: it mirrors the endpoint's JSON verbatim, unlike
 * the camelCase `OnboardingStepRecord` above, which is normalized per profile.
 * `steps_total === 0` means the hire has no checklist yet (a legacy row, or a
 * profile never opened) — render it as "not started", never as complete.
 * `pending_steps` excludes skipped steps and arrives ordered by position;
 * `hire_date` is `YYYY-MM-DD` (the endpoint filters nulls out — typed nullable
 * anyway, because a panel must not crash on a data accident).
 */
export type OnboardingSummaryRecord = {
  employee_id: number;
  full_name: string;
  hire_date: string | null;
  steps_done: number;
  steps_total: number;
  pending_steps: {
    id: number;
    step_key: string;
    position: number;
    title_ar: string;
    title_en: string;
  }[];
};

/** The two things the archive dialog asks, before it writes a departure. */
export type ArchiveForm = {
  reason: string;
  /** Last working day, `YYYY-MM-DD`. Empty means "as of now". */
  effectiveDate: string;
};

/**
 * What archiving this person would touch, read before the owner decides.
 * Mirrors `GET /employees/{id}/archive-impact`.
 */
export type EmployeeArchiveImpact = {
  id: number;
  fullName: string;
  status: string;
  futureAppointments: number;
  hasLoginAccount: boolean;
  linkedUserRole: string | null;
  showInPos: boolean;
  showInBooking: boolean;
};

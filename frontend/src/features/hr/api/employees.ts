import api from "@/services/api";
import { normalizeListResponse } from "@/services/apiAdapter";
import { normalizeEmployeeRecord } from "@/features/hr/utils/helpers";
import {
  findPhoneConflict,
  phoneDigits,
  type PhoneConflict,
} from "@/features/hr/utils/phone";
import {
  findNationalIdConflict,
  type NationalIdConflict,
} from "@/features/hr/utils/nationalId";
import type { EmployeeRecord } from "@/types/employee";
import type {
  EmployeeActivityItem,
  EmployeeArchiveImpact,
  EmployeeCompensationRecord,
  EmployeeContractRecord,
  HrStats,
  OnboardingStepRecord,
  OnboardingSummaryRecord,
} from "@/features/hr/types";

/**
 * The one place HR screens talk to `/employees`.
 *
 * Pages and hooks used to call `api.get/post` inline with the URL, the
 * pagination shape and the snake/camel normalization spelled out at every
 * call site. The list response still arrives fielded both ways depending on
 * the schema, so the normalization lives here — once — and components only
 * ever see `EmployeeRecord`.
 */

export type EmployeeListParams = {
  page: number;
  pageSize: number;
  q?: string;
  status?: string;
  excludeStatus?: string;
  jobTitle?: string;
  department?: string;
  contractEndWithinDays?: number;
  documentState?: string;
};

export async function listEmployees(params: EmployeeListParams): Promise<{
  items: EmployeeRecord[];
  total: number;
}> {
  const response = await api.get("/employees", {
    params: {
      page: params.page,
      page_size: params.pageSize,
      ...(params.q ? { q: params.q } : {}),
      ...(params.jobTitle ? { job_title: params.jobTitle } : {}),
      ...(params.status ? { status: params.status } : {}),
      ...(params.excludeStatus ? { excludeStatus: params.excludeStatus } : {}),
      ...(params.department ? { department: params.department } : {}),
      ...(params.contractEndWithinDays
        ? { contractEndWithinDays: params.contractEndWithinDays }
        : {}),
      ...(params.documentState ? { documentState: params.documentState } : {}),
    },
  });
  const normalized = normalizeListResponse<any>(response);
  return {
    items: normalized.items.map(
      (row) => normalizeEmployeeRecord(row) as EmployeeRecord,
    ),
    total: normalized.total,
  };
}

export async function getDepartments(): Promise<string[]> {
  const response = await api.get("/employees/departments");
  return Array.isArray(response.data) ? response.data : [];
}

export async function getEmployeeStats(): Promise<HrStats> {
  const response = await api.get("/employees/stats");
  return (response.data || {}) as HrStats;
}

export type ExpiringContract = {
  id: number;
  full_name: string;
  job_title: string;
  contract_end_date: string;
  days_remaining: number;
};

export async function getExpiringContracts(days = 30): Promise<ExpiringContract[]> {
  const response = await api.get("/employees/contracts-expiring", {
    params: { days },
  });
  return Array.isArray(response.data) ? response.data : [];
}

export async function getEmployeeActivity(
  employeeId: string | number,
): Promise<EmployeeActivityItem[]> {
  const response = await api.get(`/employees/${employeeId}/activity`);
  return Array.isArray(response.data) ? response.data : [];
}

export async function getArchiveImpact(
  employeeId: string | number,
): Promise<EmployeeArchiveImpact> {
  const response = await api.get(`/employees/${employeeId}/archive-impact`);
  return response.data as EmployeeArchiveImpact;
}

export async function archiveEmployee(
  employeeId: string | number,
  payload: { reason: string | null; effectiveDate: string | null },
): Promise<void> {
  await api.post(`/employees/${employeeId}/archive`, {
    reason: payload.reason,
    // Send both for compatibility: schema defines effective_date (snake_case).
    effective_date: payload.effectiveDate,
    effectiveDate: payload.effectiveDate,
  });
}

export async function restoreEmployee(employeeId: string | number): Promise<void> {
  await api.post(`/employees/${employeeId}/restore`);
}

export async function syncEmployeeServices(
  employeeId: string | number,
  // The form stores selections as string|number; the server coerces to int.
  serviceIds: (string | number)[],
): Promise<void> {
  await api.post(`/employees/${employeeId}/services`, serviceIds);
}

export async function getOnboardingSteps(
  employeeId: string | number,
): Promise<OnboardingStepRecord[]> {
  const response = await api.get(`/employees/${employeeId}/onboarding`);
  return Array.isArray(response.data) ? response.data : [];
}

export async function setOnboardingStepStatus(
  employeeId: string | number,
  stepId: string | number,
  status: "pending" | "done" | "skipped",
): Promise<OnboardingStepRecord> {
  const response = await api.put(`/employees/${employeeId}/onboarding/${stepId}`, {
    status,
  });
  return response.data as OnboardingStepRecord;
}

/**
 * F-08 — onboarding progress for recent hires (the HR page's panel). Newest
 * hire first, max 25 rows. The rows are snake_case by design — they mirror
 * the endpoint verbatim — so they keep their own `OnboardingSummaryRecord`
 * type instead of the camelCase `OnboardingStepRecord`.
 */
export async function getOnboardingSummary(
  withinDays = 30,
): Promise<OnboardingSummaryRecord[]> {
  const response = await api.get("/employees/onboarding-summary", {
    params: { within_days: withinDays },
  });
  return Array.isArray(response.data) ? response.data : [];
}

/** Upload a profile photo; resolves with its stored URL (undefined if the server sent none). */
export async function uploadEmployeeImage(file: File): Promise<string | undefined> {
  const uploadData = new FormData();
  uploadData.append("file", file);
  const response = await api.post("/employees/upload-image", uploadData, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return (response.data?.url || response.data?.profile_image_url) as
    | string
    | undefined;
}

export async function createEmployee(payload: Record<string, unknown>): Promise<{ id: number }> {
  const response = await api.post("/employees", payload);
  return response.data as { id: number };
}

export async function updateEmployee(
  employeeId: string | number,
  payload: Record<string, unknown>,
): Promise<void> {
  await api.put(`/employees/${employeeId}`, payload);
}

export async function getEmployeeContracts(
  employeeId: string | number,
): Promise<EmployeeContractRecord[]> {
  const response = await api.get(`/employees/${employeeId}/contracts`);
  return Array.isArray(response.data) ? response.data : [];
}

export async function getEmployeeCompensations(
  employeeId: string | number,
): Promise<EmployeeCompensationRecord[]> {
  const response = await api.get(`/employees/${employeeId}/compensations`);
  return Array.isArray(response.data) ? response.data : [];
}

/** Download the filtered roster as CSV (browser save dialog via anchor). */
export async function downloadEmployeeExport(params: {
  q?: string;
  status?: string;
  excludeStatus?: string;
  jobTitle?: string;
  department?: string;
  contractEndWithinDays?: number;
  documentState?: string;
  ids?: (string | number)[];
}): Promise<void> {
  const response = await api.get("/employees/export", {
    params: {
      ...(params.q ? { q: params.q } : {}),
      ...(params.jobTitle ? { job_title: params.jobTitle } : {}),
      ...(params.status ? { status: params.status } : {}),
      ...(params.excludeStatus ? { excludeStatus: params.excludeStatus } : {}),
      ...(params.department ? { department: params.department } : {}),
      ...(params.contractEndWithinDays
        ? { contractEndWithinDays: params.contractEndWithinDays }
        : {}),
      ...(params.documentState ? { documentState: params.documentState } : {}),
      ...(params.ids?.length ? { ids: params.ids.join(",") } : {}),
    },
    responseType: "blob",
  });
  const disposition = response.headers?.["content-disposition"] as string | undefined;
  const filename = disposition?.match(/filename="([^"]+)"/)?.[1] ?? "employees.csv";
  const url = URL.createObjectURL(response.data as Blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export interface IdentityConflicts {
  phoneConflict: PhoneConflict | null;
  nationalIdConflict: NationalIdConflict | null;
}

/**
 * Duplicate phone / national-id scan before a save, over the server roster
 * (the on-screen list may be filtered or paginated and miss the holder).
 * Both searches run only when their value is present; the caller decides
 * what a conflict means (toast + abort) and swallows failures itself.
 */
export async function findIdentityConflicts(args: {
  phone?: string | null;
  nationalIdDigits?: string;
  excludeId?: string | number | null;
}): Promise<IdentityConflicts> {
  const exclude = args.excludeId ?? undefined;
  const identified = (items: EmployeeRecord[]) =>
    items.filter(
      (e): e is EmployeeRecord & { id: string | number } => e.id != null,
    );
  let phoneConflict: PhoneConflict | null = null;
  if (phoneDigits(args.phone)) {
    const { items } = await listEmployees({
      page: 1,
      pageSize: 50,
      q: phoneDigits(args.phone),
    });
    phoneConflict = findPhoneConflict(args.phone, identified(items), exclude);
  }
  let nationalIdConflict: NationalIdConflict | null = null;
  if (args.nationalIdDigits) {
    const { items } = await listEmployees({
      page: 1,
      pageSize: 50,
      q: args.nationalIdDigits,
    });
    nationalIdConflict = findNationalIdConflict(
      args.nationalIdDigits,
      identified(items),
      exclude,
    );
  }
  return { phoneConflict, nationalIdConflict };
}

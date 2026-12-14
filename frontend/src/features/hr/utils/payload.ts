import { phoneDigits } from "@/features/hr/utils/phone";
import { isServiceProviderJobTitle } from "@/features/hr/utils/helpers";
import type { EmployeeRecord } from "@/types/employee";

/** Mirrors `UserRole` in `app/core/roles.py`. */
export const VALID_USER_ROLES = new Set([
  "owner",
  "admin",
  "manager",
  "cashier",
  "barber",
  "accountant",
]);

/**
 * The exact object the create/update endpoints receive, built from form
 * state. Pure on purpose: every normalization the server relies on (digits
 * only phones, null-empty dates, numeric money, the booking classification,
 * a droppable role) is testable here without rendering the wizard.
 *
 * `nationalIdDigits` comes from the national-id analysis the hook already
 * ran for validation — the digits it extracted are what gets stored, never
 * the raw typed string.
 */
export function buildEmployeePayload(
  formData: EmployeeRecord,
  opts: { nationalIdDigits: string; isEditing: boolean },
): Record<string, unknown> {
  const cleanDate = (value: unknown) =>
    value != null && String(value).trim() !== "" ? value : null;

  const payload: Record<string, unknown> = {
    ...formData,
    // Stored normalized: digits only, in English numerals, whichever
    // keyboard the owner typed on.
    phonePrimary: phoneDigits(formData.phonePrimary),
    birthDate: cleanDate(formData.birthDate),
    hireDate: cleanDate(formData.hireDate),
    contractEndDate:
      formData.contractEndDate && String(formData.contractEndDate).trim() !== ""
        ? String(formData.contractEndDate).trim()
        : null,
    email:
      formData.email && String(formData.email).trim() !== ""
        ? String(formData.email).trim()
        : null,
    profileImageUrl:
      formData.profileImageUrl && formData.profileImageUrl.trim() !== ""
        ? formData.profileImageUrl
        : null,
    nationalId: opts.nationalIdDigits || null,
    assistantOfBarberId: formData.assistantOfBarberId
      ? parseInt(String(formData.assistantOfBarberId))
      : null,
    baseSalary: Number(formData.baseSalary) || 0,
    commissionRate: Number(formData.commissionRate) || 0,
    fixedBonus: Number(formData.fixedBonus) || 0,
    defaultDeductions: Number(formData.defaultDeductions) || 0,
    // The booking switch is a classification, not a free toggle: a
    // cashier or accountant is never "on the public site". The server
    // drops it regardless — normalizing here too means the saved copy
    // matches what the form showed.
    showInBooking:
      isServiceProviderJobTitle(formData.jobTitle) && Boolean(formData.showInBooking),
    // Never let an unrecognised role block the save: an invalid one makes the
    // backend answer 400 for the whole request. `null` tells
    // `create_employee` to derive it from the job title instead.
    role: VALID_USER_ROLES.has(formData.role ?? "") ? formData.role : null,
  };

  // Ensure password is not sent as empty string on update (keep existing)
  if (opts.isEditing && (!payload.password || String(payload.password).trim() === "")) {
    delete payload.password;
  }

  return payload;
}

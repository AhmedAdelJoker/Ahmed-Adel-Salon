/**
 * Phone identity for the reception quick-client form.
 *
 * Mirrors `normalize_phone` in `backend/app/models/customer.py` (the fold the
 * customer record and the phone search use) and reuses the project-wide
 * dialability validator in `features/hr/utils/phone`, whose rules are the twin
 * of `phone_error` in `backend/app/core/employee_rules.py`.
 *
 * The old form was the only validator (a narrow Egyptian-mobile regex), so a
 * number stored as `+20...` could be found by the phone search but never
 * submitted. Folding first and validating the folded value keeps the frontend
 * acceptance set exactly the server's.
 */
import { validatePhone } from "@/features/hr/utils/phone";

/** Digits-only phone with the Egyptian country prefix folded to a leading 0. */
export function normalizeSalonPhone(value: unknown): string {
  const raw = String(value ?? "").trim();
  const digits = raw.replace(/\D/g, "");
  if (raw.startsWith("+20") && digits.startsWith("20")) {
    return "0" + digits.slice(2);
  }
  if (digits.startsWith("0020")) {
    return "0" + digits.slice(4);
  }
  if (digits.startsWith("20") && digits.length === 12) {
    return "0" + digits.slice(2);
  }
  return digits;
}

/**
 * Reason the number cannot be a customer phone, or null when it is accepted.
 * The returned text is the validator's Arabic fallback; callers that have a
 * translation context show their own localized message instead.
 */
export function salonPhoneError(value: unknown): string | null {
  return validatePhone(normalizeSalonPhone(value));
}

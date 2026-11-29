/**
 * Who may operate the vault.
 *
 * The backend guards `POST /api/v1/cashbox/transactions` with
 * `require_shift_operator` (backend/app/api/deps.py) — the roles
 * "cashier", "manager", "admin", "owner". The accountant is deliberately not
 * on that list: the endpoint documents that the accountant stays read/audit
 * only.
 *
 * The screen used to show the deposit and withdraw buttons to every role that
 * can open it, so an accountant saw two controls that could only ever answer
 * 403. The buttons are hidden here, and the modal is closed for anyone
 * outside the list.
 */
export const VAULT_OPERATOR_ROLES = ["cashier", "manager", "admin", "owner"] as const;

/** Whether the signed-in role may record a vault movement. */
export function canOperateCashbox(role: unknown): boolean {
  const normalized = String(role ?? "").trim().toLowerCase();
  return (VAULT_OPERATOR_ROLES as readonly string[]).includes(normalized);
}

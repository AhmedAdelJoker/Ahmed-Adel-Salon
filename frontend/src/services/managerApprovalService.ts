import api from "@/services/api";
import { normalizeItemResponse } from "@/services/apiAdapter";

export type ManagerApprovalPurpose =
  | "invoice_create"
  | "draft_finalize"
  | "shift_close"
  | "financial_rules_update";

export interface ManagerApprovalResult {
  approval_token: string;
  token_type: "manager_approval";
  expires_in_seconds: number;
  purpose: ManagerApprovalPurpose;
  approver: {
    id: number;
    username: string;
    full_name: string | null;
    role: string | null;
  };
}

/**
 * Exchange manager credentials for a short-lived, purpose-bound token.
 *
 * This is the ONLY place a manager password leaves the approval dialog.
 * The invoice/shift payloads carry the returned token instead, so the
 * password never lands in a stored request hash or the offline queue.
 */
export const managerApprovalService = {
  issue: async (
    username: string,
    password: string,
    purpose: ManagerApprovalPurpose,
    binding?: string,
  ): Promise<ManagerApprovalResult> => {
    const response = await api.post("/auth/manager-approval", {
      username: username.trim(),
      password,
      purpose,
      ...(binding ? { binding } : {}),
    });
    return normalizeItemResponse<ManagerApprovalResult>(response) as ManagerApprovalResult;
  },
};

export default managerApprovalService;

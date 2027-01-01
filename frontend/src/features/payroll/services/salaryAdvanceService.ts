import api from "@/services/api";
import { normalizeItemResponse, normalizeListResponse } from "@/services/apiAdapter";
import { normalizeKeysToSnake } from "@/lib/api/caseNormalize";

/** The advances of one run: the rows that have not been deducted yet. */
export interface AdvanceListParams {
  is_deducted?: boolean;
  employee_id?: string | number;
}

/** A new advance. The amount is a number: the server stores money, not text. */
export interface AdvanceCreatePayload {
  employee_id: string;
  amount: number;
  description: string;
  advance_date: string;
}

const salaryAdvanceService = {
  list: (params: AdvanceListParams) =>
    api.get("/salary-advances", { params }).then(normalizeListResponse).then(normalizeKeysToSnake),
  create: (payload: AdvanceCreatePayload) =>
    api.post("/salary-advances", payload).then(normalizeItemResponse).then(normalizeKeysToSnake),
  remove: (id: number | string) =>
    api.delete(`/salary-advances/${id}`).then(normalizeItemResponse).then(normalizeKeysToSnake),
};

export default salaryAdvanceService;

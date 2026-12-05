import api from "@/services/api";
import { normalizeItemResponse, normalizeListResponse } from "@/services/apiAdapter";
import { normalizeKeysToSnake } from "@/lib/api/caseNormalize";

type Params = Record<string, unknown>;

import type { SalaryDischarge, SalaryDischargeCreatePayload } from "@/types/payroll";

const payrollService = {
  list: (params: Params) =>
    api.get("/payroll", { params }).then(normalizeListResponse).then(normalizeKeysToSnake),
  discharges: (params: Params) =>
    api.get("/payroll/discharges", { params }).then(normalizeListResponse).then(normalizeKeysToSnake) as Promise<SalaryDischarge[]>,
  discharge: (id: number | string) =>
    api.get(`/payroll/discharges/${id}`).then(normalizeItemResponse).then(normalizeKeysToSnake),
  createDischarge: (payload: SalaryDischargeCreatePayload) =>
    api.post("/payroll/discharges", payload).then(normalizeItemResponse).then(normalizeKeysToSnake),
  approveDischarge: (id: number | string) =>
    api.post(`/payroll/discharges/${id}/approve`).then(normalizeItemResponse).then(normalizeKeysToSnake),
  payDischarge: (id: number | string) =>
    api.post(`/payroll/discharges/${id}/pay`).then(normalizeItemResponse).then(normalizeKeysToSnake),
  cancelDischarge: (id: number | string) =>
    api.post(`/payroll/discharges/${id}/cancel`).then(normalizeItemResponse).then(normalizeKeysToSnake),
  insights: (params: Params) =>
    api.get("/payroll/insights", { params }).then(normalizeItemResponse).then(normalizeKeysToSnake),
  summary: (params: Params) =>
    api.get("/payroll/summary", { params }).then(normalizeItemResponse).then(normalizeKeysToSnake),
  archive: (params: Params) =>
    api.get("/payroll/archive", { params }).then(normalizeListResponse).then(normalizeKeysToSnake),
  calculate: (payload: Params) =>
    api.post("/payroll/calculate", payload).then(normalizeListResponse).then(normalizeKeysToSnake),
  create: (payload: Params) =>
    api.post("/payroll", payload).then(normalizeItemResponse).then(normalizeKeysToSnake),
  update: (id: number | string, payload: Params) =>
    api.put(`/payroll/${id}`, payload).then(normalizeItemResponse).then(normalizeKeysToSnake),
  remove: (id: number | string) =>
    api.delete(`/payroll/${id}`).then(normalizeItemResponse).then(normalizeKeysToSnake),
  pay: (id: number | string, payload?: Params) =>
    api.post(`/payroll/${id}/pay`, payload).then(normalizeItemResponse).then(normalizeKeysToSnake),
  bulkPay: (payload: Params) =>
    api.post("/payroll/pay-bulk", payload).then(normalizeItemResponse).then(normalizeKeysToSnake),
  audit: (id: number | string) =>
    api.post(`/payroll/${id}/audit`).then(normalizeItemResponse).then(normalizeKeysToSnake),
  cancel: (id: number | string) =>
    api.post(`/payroll/${id}/cancel`).then(normalizeItemResponse).then(normalizeKeysToSnake),
  expectedNet: (params: Params) =>
    api.get("/payroll/expected-net", { params }).then(normalizeItemResponse).then(normalizeKeysToSnake),
};

export default payrollService;

/**
 * The financial saved-views API module (now delegating to the shared
 * savedViewsService): wire format, kind scoping and payload normalisation.
 */
import { describe, it, expect, vi, beforeEach, type Mock } from "vitest";

vi.mock("@/services/api", () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

import api from "@/services/api";
import {
  createFinancialSavedView,
  deleteFinancialSavedView,
  listFinancialSavedViews,
  updateFinancialSavedView,
} from "@/features/financial-reports/api/savedViews";

const mockApi = api as unknown as { get: Mock; post: Mock; put: Mock; delete: Mock };

beforeEach(() => {
  vi.clearAllMocks();
});

describe("financial saved views API", () => {
  it("lists its own kind and normalises stored payloads", async () => {
    mockApi.get.mockResolvedValueOnce({
      data: [{ id: 7, name: "شهري", payload: { tab: "cashflow" } }],
    });

    const rows = await listFinancialSavedViews();

    expect(mockApi.get).toHaveBeenCalledWith("/saved-views", {
      params: { kind: "financial_report" },
    });
    expect(rows).toEqual([
      { id: "7", name: "شهري", tab: "cashflow", from: "", to: "", preset: "month", compare: "prev" },
    ]);
  });

  it("treats a non-array list response as empty", async () => {
    mockApi.get.mockResolvedValueOnce({ data: { unexpected: true } });
    await expect(listFinancialSavedViews()).resolves.toEqual([]);
  });

  it("creates with kind, name and payload", async () => {
    const snapshot = {
      tab: "overview",
      from: "2026-12-01",
      to: "2026-12-18",
      preset: "custom",
      compare: "prev",
    };
    mockApi.post.mockResolvedValueOnce({ data: { id: "9", name: "عرض", payload: snapshot } });

    const row = await createFinancialSavedView("عرض", snapshot);

    expect(mockApi.post).toHaveBeenCalledWith("/saved-views", {
      kind: "financial_report",
      name: "عرض",
      payload: snapshot,
    });
    expect(row).toEqual({ id: "9", name: "عرض", ...snapshot });
  });

  it("updates the payload only and deletes by id", async () => {
    const snapshot = { tab: "expenses", from: "", to: "", preset: "month", compare: "lastYear" };
    mockApi.put.mockResolvedValueOnce({ data: { id: 3, name: "قديم", payload: snapshot } });

    const row = await updateFinancialSavedView("3", snapshot);

    expect(mockApi.put).toHaveBeenCalledWith("/saved-views/3", { payload: snapshot });
    expect(row.id).toBe("3");

    mockApi.delete.mockResolvedValueOnce({});
    await deleteFinancialSavedView(3);
    expect(mockApi.delete).toHaveBeenCalledWith("/saved-views/3");
  });
});

import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import api from "@/services/api";
import "@/i18n";
import i18n from "@/i18n";
import { CohortRetentionPanel } from "@/features/operational-reports";

vi.mock("@/services/api", () => ({
  default: { get: vi.fn() },
}));

const apiGet = vi.mocked(api.get);

function wrapper({ children }: { children: React.ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

/**
 * The cohort matrix: the current salon month is the elapsed-time ruler, so
 * a cohort from two months ago gets three real columns and the rest "not
 * yet" dashes — never a fake 0% for a month that has not happened.
 */
describe("CohortRetentionPanel", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await i18n.changeLanguage("ar");
  });

  it("renders retention cells and future months as dashes", async () => {
    apiGet.mockResolvedValueOnce({
      data: {
        cohorts: [
          { cohort: "2026-10", size: 4, retention: [100, 50, 25, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
          { cohort: "2026-12", size: 2, retention: [100, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
        ],
      },
    } as never);

    render(<CohortRetentionPanel locale="ar-EG" />, { wrapper });

    await waitFor(() => expect(screen.getAllByText("100%")).toHaveLength(2));
    expect(apiGet).toHaveBeenCalledWith("/reports/customer-cohorts");
    expect(screen.getByText("50%")).toBeInTheDocument();
    expect(screen.getByText("25%")).toBeInTheDocument();
    // Offsets past the current salon month render as dashes; the expected
    // count follows today's month so the test stays valid whenever it runs
    // (the 50%/25% cells above need the run date to be Dec 2026 or later).
    const MONTHS = 12;
    const idx = (y: number, m: number) => y * 12 + (m - 1);
    const now = new Date();
    const current = idx(now.getFullYear(), now.getMonth() + 1);
    const dashes = (cohortIdx: number) =>
      MONTHS - (Math.min(MONTHS - 1, Math.max(0, current - cohortIdx)) + 1);
    expect(screen.getAllByText("—")).toHaveLength(dashes(idx(2026, 12)) + dashes(idx(2026, 10)));
  });

  it("shows the empty state when there are no cohorts", async () => {
    apiGet.mockResolvedValueOnce({ data: { cohorts: [] } } as never);

    render(<CohortRetentionPanel locale="ar-EG" />, { wrapper });

    await waitFor(() => expect(screen.getByText("لا بيانات احتفاظ بعد")).toBeInTheDocument());
    expect(screen.queryByText("100%")).toBeNull();
  });
});

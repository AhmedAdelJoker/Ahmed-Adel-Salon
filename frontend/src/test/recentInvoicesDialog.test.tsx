import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@testing-library/jest-dom";

const mocks = vi.hoisted(() => ({ apiGet: vi.fn() }));

vi.mock("@/services/api", () => ({
  default: { get: mocks.apiGet, post: vi.fn() },
}));

vi.mock("@/context/SalonContext", () => ({
  useSalon: () => ({ settings: {} }),
}));

vi.mock("@/hooks/useAppLocale", () => ({
  useIntlLocale: () => "ar-EG",
}));

vi.mock("@/lib/print/receipt", () => ({
  printThermalReceipt: vi.fn(),
}));

vi.mock("react-i18next", async () => {
  const arPos = (await import("@/i18n/locales/ar/pos.json")).default as Record<
    string,
    unknown
  >;
  const lookup = (key: string): string => {
    const value = key
      .split(".")
      .reduce<unknown>(
        (node, part) =>
          node && typeof node === "object"
            ? (node as Record<string, unknown>)[part]
            : undefined,
        arPos,
      );
    return typeof value === "string" ? value : key;
  };
  return {
    useTranslation: () => ({
      t: (key: string, options?: Record<string, unknown>) =>
        lookup(key).replace(/\{\{(\w+)\}\}/g, (_match, name: string) =>
          String(options?.[name] ?? ""),
        ),
    }),
  };
});

import RecentInvoicesDialog from "@/pages/cashier/POS/components/RecentInvoicesDialog";

function renderDialog() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <RecentInvoicesDialog open onOpenChange={() => {}} />
    </QueryClientProvider>,
  );
}

describe("RecentInvoicesDialog copy (POS-22)", () => {
  beforeEach(() => {
    mocks.apiGet.mockReset();
  });

  it("shows the empty message only when the list is actually empty", async () => {
    mocks.apiGet.mockResolvedValueOnce({ data: [] });
    renderDialog();

    // The description and the body both carry the empty state.
    await waitFor(() =>
      expect(screen.getAllByText("لا توجد فواتير اليوم بعد").length).toBeGreaterThan(0),
    );
  });

  it("describes the populated list instead of claiming it is empty", async () => {
    mocks.apiGet.mockResolvedValueOnce({
      data: [
        {
          id: 1,
          invoice_no: "INV-1",
          customer_name: "Sara",
          total_amount: 120,
          created_at: new Date().toISOString(),
        },
      ],
    });
    renderDialog();

    await waitFor(() =>
      expect(screen.getByText(/1 فاتورة اليوم/)).toBeInTheDocument(),
    );
    expect(
      screen.queryByText("لا توجد فواتير اليوم بعد"),
    ).not.toBeInTheDocument();
  });
});

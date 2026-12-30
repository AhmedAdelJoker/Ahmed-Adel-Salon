import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_FINANCIAL_RULES,
  PreviewPanel,
  previewFinancialRules,
} from "@/features/financial-rules";
import type { TranslateFn } from "@/i18n";

vi.mock("@/features/financial-rules/services/financialRulesService", () => ({
  getFinancialRules: vi.fn(),
  saveFinancialRules: vi.fn(),
  getFinancialRulesHistory: vi.fn(),
  restoreFinancialRules: vi.fn(),
  previewFinancialRules: vi.fn(),
  downloadFinancialRulesExport: vi.fn(),
}));

const t = ((key: string, options?: Record<string, unknown>) =>
  options?.count !== undefined ? `${key}:${options.count}` : key) as unknown as TranslateFn;

function renderPanel(draftRules = DEFAULT_FINANCIAL_RULES) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <PreviewPanel draftRules={draftRules} t={t} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(previewFinancialRules).mockReset();
  vi.mocked(previewFinancialRules).mockResolvedValue({
    tax_rate: 14,
    taxable_amount: 1000,
    tax_amount: 140,
    final_total: 1140,
    discount_cap: 500,
    discount_within_cap: true,
    discount_reason_required: false,
    manager_approval_required: false,
    payment_method_enabled: true,
  } as never);
});

describe("PreviewPanel", () => {
  it("simulates the draft and shows till outcomes", async () => {
    renderPanel({ ...DEFAULT_FINANCIAL_RULES, defaultPaymentMethod: "card" });

    expect(await screen.findByText("finRules.previewTaxable")).toBeInTheDocument();
    expect(screen.getByText("finRules.previewTotal")).toBeInTheDocument();
    expect(
      screen.getByText((content) => content.includes("finRules.previewWithinCap")),
    ).toBeInTheDocument();
    expect(previewFinancialRules).toHaveBeenCalled();
    const request = vi.mocked(previewFinancialRules).mock.calls[0][0] as {
      paymentMethod: string;
      subtotal: number;
    };
    expect(request.paymentMethod).toBe("card");
    expect(request.subtotal).toBe(1000);
  });

  it("marks disabled channels in the method selector", async () => {
    renderPanel({
      ...DEFAULT_FINANCIAL_RULES,
      enabledPaymentMethods: {
        ...DEFAULT_FINANCIAL_RULES.enabledPaymentMethods,
        wallet: false,
      },
    });

    const walletButton = await screen.findByRole("button", {
      name: /finRulesHook\.pay\.wallet/,
    });
    await waitFor(() =>
      expect(walletButton.textContent).toContain("finRules.previewChannelOff"),
    );
  });
});

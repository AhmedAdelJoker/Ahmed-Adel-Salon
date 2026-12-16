import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import i18n from "@/i18n";
import FinancialRules from "@/pages/owner/FinancialRules";
import {
  DEFAULT_FINANCIAL_RULES,
  FINANCIAL_RULES_STORAGE_KEY,
} from "@/features/financial-rules";

/**
 * Page-level guards for the approval ceremony. These behaviors were once
 * lost in a parallel rewrite while every unit test stayed green, so they
 * are pinned from the page itself: the review step must show the old and
 * new values, and Undo must ask before it throws the draft away.
 */

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, role: "owner", full_name: "Owner" } }),
}));

vi.mock("@/services/api", () => ({
  default: { get: vi.fn(), put: vi.fn() },
}));

vi.mock("@/services/managerApprovalService", () => ({
  managerApprovalService: { issue: vi.fn() },
}));

vi.mock("react-hot-toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

import api from "@/services/api";

const apiGet = vi.mocked(api.get);
const apiPut = vi.mocked(api.put);

const t = (key: string) => i18n.t(key, { ns: "owner" });
const byId = (id: string) => document.getElementById(id) as HTMLElement | null;

function seedStoredDraft(saved: object, draft: object) {
  const stored = { saved, draft, version: 3 };
  vi.mocked(window.localStorage.getItem).mockImplementation((key: string) =>
    key === `${FINANCIAL_RULES_STORAGE_KEY}.u1`
      ? JSON.stringify(stored)
      : key === "language"
        ? "ar"
        : null,
  );
}

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const router = createMemoryRouter(
    [
      {
        path: "/",
        element: (
          <QueryClientProvider client={client}>
            <FinancialRules />
          </QueryClientProvider>
        ),
      },
    ],
    { initialEntries: ["/"] },
  );
  return { router, ...render(<RouterProvider router={router} />) };
}

describe("financial rules approval ceremony", () => {
  // This project does not enable vitest globals, so RTL cannot register
  // its automatic cleanup: an open dialog from one test would hide the
  // next test's page behind the modal.
  afterEach(cleanup);

  beforeEach(async () => {
    vi.clearAllMocks();
    // clearAllMocks keeps implementations: restore the setup default so a
    // stored draft from one test never leaks into the next.
    vi.mocked(window.localStorage.getItem).mockImplementation((key: string) =>
      key === "language" ? "ar" : null,
    );
    await i18n.changeLanguage("ar");
    apiGet.mockImplementation(async (url: string) => {
      if (url === "/financial-rules") {
        return { data: { ...DEFAULT_FINANCIAL_RULES, version: 3 } } as never;
      }
      return { data: [] } as never;
    });
    apiPut.mockResolvedValue({
      data: { ...DEFAULT_FINANCIAL_RULES, version: 4 },
    } as never);
  });

  it("shows the saved and draft values in the sensitive-save review", async () => {
    // The approver gate is on in the saved copy; only the VAT rate is a draft.
    seedStoredDraft(
      { ...DEFAULT_FINANCIAL_RULES, requireSecondApproverForSensitiveRules: true },
      {
        ...DEFAULT_FINANCIAL_RULES,
        requireSecondApproverForSensitiveRules: true,
        taxRate: 14,
      },
    );
    renderPage();

    await waitFor(() => expect(byId("dock-save-btn")).not.toBeDisabled());

    fireEvent.change(byId("dock-change-reason")!, {
      target: { value: "VAT increase" },
    });
    fireEvent.change(byId("dock-approver-username")!, {
      target: { value: "manager" },
    });
    fireEvent.change(byId("dock-approver-password")!, {
      target: { value: "secret" },
    });
    fireEvent.click(byId("dock-save-btn")!);

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(t("finRules.sensitiveTitle"))).toBeInTheDocument();
    // formatRuleValue renders the numeric values as-is: saved 0 → draft 14.
    expect(within(dialog).getByText("0")).toBeInTheDocument();
    expect(within(dialog).getByText("14")).toBeInTheDocument();
    expect(apiPut).not.toHaveBeenCalled();

    // Close properly: an open Radix modal keeps the scroll lock on body,
    // which would hide the next test's page from the a11y tree.
    fireEvent.click(
      within(dialog).getByRole("button", { name: t("finRules.cancelAction") }),
    );
  });

  it("asks before Undo discards the draft", async () => {
    seedStoredDraft(DEFAULT_FINANCIAL_RULES, {
      ...DEFAULT_FINANCIAL_RULES,
      taxRate: 14,
    });
    renderPage();

    await waitFor(() => expect(byId("dock-save-btn")).not.toBeDisabled());

    fireEvent.click(screen.getAllByRole("button", { name: t("finRules.undo") })[0]);

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(t("finRules.undoConfirmTitle"))).toBeInTheDocument();
    // Still dirty while the confirmation is open.
    expect(byId("dock-save-btn")).not.toBeDisabled();

    fireEvent.click(within(dialog).getByRole("button", { name: t("finRules.undo") }));

    await waitFor(() => expect(byId("dock-save-btn")).toBeDisabled());
  });

  it("keeps the tab in the URL while a draft is dirty (query is not navigation)", async () => {
    // A dirty draft must not turn ?tab= into a blocked navigation: only a
    // pathname change should raise the leave dialog.
    seedStoredDraft(DEFAULT_FINANCIAL_RULES, {
      ...DEFAULT_FINANCIAL_RULES,
      taxRate: 14,
    });
    const { router } = renderPage();

    await waitFor(() => expect(byId("dock-save-btn")).not.toBeDisabled());
    // First paint on the default tab must not stamp ?tab=overview.
    expect(router.state.location.search).toBe("");

    fireEvent.focusIn(
      screen.getByRole("tab", { name: t("finRules.tabs.payments") }),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("tab", { name: t("finRules.tabs.payments") }),
      ).toHaveAttribute("aria-selected", "true"),
    );
    await waitFor(() =>
      expect(router.state.location.search).toBe("?tab=payments"),
    );
  });
});

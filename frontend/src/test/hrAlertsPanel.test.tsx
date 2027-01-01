import { describe, it, expect, vi } from "vitest";
import "@/i18n";
import { render, screen, fireEvent } from "@testing-library/react";
import i18n from "@/i18n";
import HrAlertsPanel from "@/features/hr/components/HrAlertsPanel";
import type { DocumentRecord } from "@/types/employee";
import type { ExpiringContract } from "@/features/hr/api/employees";

/**
 * HR-02 — the unified expirations panel that replaced the two stacked alert
 * bars on the HR page.
 *
 * The panel's copy is partly staged for merge (`hr.alertsPanelTitle`,
 * `hr.contractDaysLeft` in hr02.*.json); until the merge lands, i18next
 * resolves those keys to the key itself. Every text assertion below therefore
 * compares against `i18n.t(...)` computed exactly the way the component
 * computes it, so the suite passes both pre- and post-merge.
 */

/** Same lookup the component performs (owner namespace). */
function tr(key: string, options?: Record<string, unknown>): string {
  return i18n.t(key, { ns: "owner", ...options });
}

function doc(overrides: Partial<DocumentRecord> = {}): DocumentRecord {
  return {
    id: 1,
    employeeName: "أحمد علي",
    title: "شهادة صحية",
    expiryDate: "2026-12-30",
    ...overrides,
  };
}

function contract(
  overrides: Partial<ExpiringContract> = {},
): ExpiringContract {
  return {
    id: 10,
    full_name: "سارة إدريس",
    job_title: "مصفف",
    contract_end_date: "2026-12-28",
    days_remaining: 5,
    ...overrides,
  };
}

describe("HrAlertsPanel", () => {
  it("renders nothing when there is nothing to announce", () => {
    const { container } = render(
      <HrAlertsPanel expiringDocs={[]} expiringContracts={[]} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("shows the documents section alone when contracts are empty", () => {
    render(<HrAlertsPanel expiringDocs={[doc()]} expiringContracts={[]} />);

    expect(screen.getByText(tr("hr.docExpiryAlert"))).toBeTruthy();
    expect(
      screen.getByText(tr("hr.docExpiryMessage", { count: 1 })),
    ).toBeTruthy();
    expect(screen.queryByText(tr("hr.contractsExpiringTitle"))).toBeNull();
    // No contracts means no clickable chips at all.
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows the contracts section alone when documents are empty", () => {
    render(
      <HrAlertsPanel expiringDocs={[]} expiringContracts={[contract()]} />,
    );

    expect(screen.getByText(tr("hr.contractsExpiringTitle"))).toBeTruthy();
    expect(
      screen.getByText(tr("hr.contractsExpiringHint", { count: 1 })),
    ).toBeTruthy();
    // Each chip carries its own days-remaining suffix.
    expect(screen.getByText(tr("hr.contractDaysLeft", { days: 5 }))).toBeTruthy();
    expect(screen.queryByText(tr("hr.docExpiryAlert"))).toBeNull();
  });

  it("merges both sections into one card", () => {
    const { container } = render(
      <HrAlertsPanel expiringDocs={[doc()]} expiringContracts={[contract()]} />,
    );

    // The warning card chrome (bg-warning-bg) belongs to exactly one element:
    // the panel root. Both sections live inside it.
    const cards = container.querySelectorAll(".bg-warning-bg");
    expect(cards).toHaveLength(1);

    const card = cards[0];
    expect(card.contains(screen.getByText(tr("hr.alertsPanelTitle")))).toBe(
      true,
    );
    expect(card.contains(screen.getByText(tr("hr.docExpiryAlert")))).toBe(true);
    expect(
      card.contains(screen.getByText(tr("hr.contractsExpiringTitle"))),
    ).toBe(true);
  });

  it("opens any contract's file, not only the first one", () => {
    const onContractClick = vi.fn();
    const first = contract({ id: 11, full_name: "سارة إدريس" });
    const second = contract({
      id: 12,
      full_name: "محمد فايز",
      days_remaining: 9,
    });

    render(
      <HrAlertsPanel
        expiringDocs={[]}
        expiringContracts={[first, second]}
        onContractClick={onContractClick}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /سارة إدريس/ }));
    expect(onContractClick).toHaveBeenCalledTimes(1);
    expect(onContractClick).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 11 }),
    );

    fireEvent.click(screen.getByRole("button", { name: /محمد فايز/ }));
    expect(onContractClick).toHaveBeenCalledTimes(2);
    expect(onContractClick).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 12 }),
    );
  });

  it("caps each section at three chips and badges the overflow", () => {
    const docs = [1, 2, 3, 4].map((n) =>
      doc({ id: n, employeeName: `موظف رقم ${n}` }),
    );
    const contracts = [1, 2, 3, 4].map((n) =>
      contract({ id: n, full_name: `عقد رقم ${n}` }),
    );

    render(<HrAlertsPanel expiringDocs={docs} expiringContracts={contracts} />);

    // Both sections overflow by one and show the same +1 badge.
    expect(screen.getAllByText("+1")).toHaveLength(2);
    expect(screen.getByText("موظف رقم 3")).toBeTruthy();
    expect(screen.queryByText("موظف رقم 4")).toBeNull();
    // Only the first three contracts are interactive.
    expect(screen.getAllByRole("button")).toHaveLength(3);
    expect(screen.queryByRole("button", { name: /عقد رقم 4/ })).toBeNull();
  });

  it("announces the panel politely as a status region", () => {
    render(<HrAlertsPanel expiringDocs={[doc()]} expiringContracts={[]} />);

    const panel = screen.getByRole("status");
    expect(panel).toBeTruthy();
    expect(panel.getAttribute("aria-live")).toBe("polite");
  });
});

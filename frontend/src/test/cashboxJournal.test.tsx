import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import i18n from "@/i18n";
import { CashboxJournal } from "@/features/cashbox";
import type { Transaction } from "@/types/cashbox";

const row: Transaction = {
  id: 7,
  transaction_no: "CASH-0007",
  reference_no: "REF-7",
  type: "invoice_payment",
  notes: null,
  payment_method: "cash",
  direction: "in",
  is_voided: 0,
  // 22:30 UTC on Dec 5 is already Dec 6 in Africa/Cairo.
  transaction_date: "2026-12-05T22:30:00Z",
  created_at: "2026-12-05T22:30:00Z",
  amount: 250,
  balance_after: 1250,
};

function renderJournal(showSettlementLink: boolean) {
  return render(
    <MemoryRouter>
      <CashboxJournal
        rows={[row]}
        onView={vi.fn()}
        onPrint={vi.fn()}
        showSettlementLink={showSettlementLink}
      />
    </MemoryRouter>,
  );
}

describe("CashboxJournal settlement shortcut", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("ar");
  });

  it("links each movement to the drawer settlement for its salon-local day", () => {
    renderJournal(true);

    const label = "فتح تسوية هذا اليوم";
    const links = screen.getAllByRole("link", { name: label });
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      expect(link).toHaveAttribute(
        "href",
        "/owner/cashbox-settlement?date=2026-12-06&view=day&archiveMonth=2026-12",
      );
    }
  });

  it("hides the settlement shortcut without permission", () => {
    renderJournal(false);
    expect(screen.queryByRole("link", { name: "فتح تسوية هذا اليوم" })).not.toBeInTheDocument();
  });
});

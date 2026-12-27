/**
 * CustomerCards accessibility guards.
 *
 * Live axe run on /customers (cards view) reported:
 *  - nested-interactive: the card container was role="button" and wrapped a
 *    checkbox and two <button>s.
 *  - color-contrast: the spend figure used `text-success` (emerald-600,
 *    3.77:1 on the white card) instead of `text-success-content`
 *    (emerald-700, 5.49:1).
 *
 * axe-core cannot measure color contrast under jsdom (no canvas), so the
 * contrast fix is guarded as a token contract; the nesting fix is covered by
 * both axe and a DOM assertion.
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import axe from "axe-core";
import { toHaveNoViolations } from "jest-axe";
import "@testing-library/jest-dom";

import "@/i18n";
import i18n from "@/i18n";
import CustomerCards from "@/features/customers/components/CustomerCards";
import type { Customer } from "@/features/customers/types";

declare module "vitest" {
  interface Assertion<T = any> {
    toHaveNoViolations(): T;
  }
}

expect.extend(toHaveNoViolations);

const makeCustomer = (overrides: Partial<Customer> = {}): Customer => ({
  customer_id: 1,
  first_name: "Ahmed",
  last_name: "Adel",
  phone: "01000000001",
  loyalty_points: 30,
  lifetime_spend: 300,
  visits_count: 3,
  current_tier: "Gold",
  cancellation_count: 0,
  created_at: "2026-01-01T10:00:00",
  ...overrides,
});

function renderCards() {
  const onOpenDetails = vi.fn();
  const onDelete = vi.fn();
  const onSelect = vi.fn();
  const utils = render(
    <CustomerCards
      rows={[
        makeCustomer(),
        makeCustomer({
          customer_id: 2,
          first_name: "Mona",
          last_name: "Samy",
          phone: "01000000002",
          visits_count: 12,
          lifetime_spend: 1200,
          current_tier: "Bronze",
        }),
      ]}
      canArchive
      onOpenDetails={onOpenDetails}
      onDelete={onDelete}
      onSelect={onSelect}
    />,
  );
  return { ...utils, onOpenDetails, onDelete, onSelect };
}

describe("CustomerCards accessibility", () => {
  it("has no axe violations", async () => {
    await i18n.changeLanguage("ar");
    const { container } = renderCards();

    const results = await axe.run(container, {
      rules: {
        "nested-interactive": { enabled: true },
        "button-name": { enabled: true },
        "aria-allowed-attr": { enabled: true },
      },
    });

    expect(results).toHaveNoViolations();
  });

  it("never nests interactive controls inside another interactive element", () => {
    const { container } = renderCards();

    // The card container itself must not pretend to be a button.
    expect(container.querySelector('[role="button"]')).toBeNull();

    const interactive = container.querySelectorAll<HTMLElement>(
      'button, input, a[href], [role="button"], [role="link"]',
    );
    expect(interactive.length).toBeGreaterThan(0);
    interactive.forEach((el) => {
      const ancestor = el.parentElement?.closest(
        'button, a[href], [role="button"], [role="link"]',
      );
      expect(ancestor).toBeNull();
    });
  });

  it("opens the customer record from the primary card action", async () => {
    await i18n.changeLanguage("ar");
    const { onOpenDetails } = renderCards();

    fireEvent.click(
      screen.getByRole("button", { name: /Ahmed Adel/ }),
    );

    expect(onOpenDetails).toHaveBeenCalledTimes(1);
    expect(onOpenDetails).toHaveBeenCalledWith(
      expect.objectContaining({ customer_id: 1 }),
    );
  });

  it("archives from the secondary action without opening details", async () => {
    await i18n.changeLanguage("ar");
    const { onOpenDetails, onDelete } = renderCards();

    fireEvent.click(screen.getAllByRole("button", { name: "أرشفة" })[0]);

    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onOpenDetails).not.toHaveBeenCalled();
  });

  it("uses the AA contrast token for the spend figure", () => {
    const { container } = renderCards();

    const spend = container.querySelector<HTMLElement>(
      "span.font-black.text-success-content",
    );
    expect(spend).not.toBeNull();
    // Exact class token: `text-success` (emerald-600) is 3.77:1 on white.
    expect(spend!.classList.contains("text-success")).toBe(false);
  });
});

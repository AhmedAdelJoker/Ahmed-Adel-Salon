import React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

import POSBottomNav from "@/pages/cashier/POS/components/POSBottomNav";

/**
 * POS-19 (Likely/Needs Testing): the mobile bar announced `tablist/tab`
 * without any `tabpanel`/`aria-controls` or arrow-key handling. It is a
 * navigation landmark, so the complete pattern is `nav` + `aria-current`.
 */
describe("POSBottomNav ARIA semantics", () => {
  const renderNav = (activeView: string) =>
    render(
      <POSBottomNav
        activeView={activeView}
        setActiveView={() => {}}
        cartLength={0}
        readyAppointmentsLength={0}
      />,
    );

  it("is a labelled navigation landmark, not an incomplete tablist", () => {
    renderNav("items");
    const nav = screen.getByRole("navigation", { name: "nav.label" });
    expect(nav).toBeInTheDocument();
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
  });

  it("marks only the active destination with aria-current=page", () => {
    renderNav("cart");
    const buttons = screen.getAllByRole("button");
    const current = buttons.filter(
      (button) => button.getAttribute("aria-current") === "page",
    );
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveAttribute("aria-label", "nav.cart");
  });
});

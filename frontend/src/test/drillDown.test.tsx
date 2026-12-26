import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

import { MetricCard } from "@/components/shared/MetricCard";
import { OpKpiCell } from "@/features/operational-reports";

/**
 * Drill-down tiles: a KPI card with onClick becomes a keyboard-focusable
 * button, while clicks on the inner definition <details> stay disclosures
 * (they must not also trigger the drill-down).
 */
describe("MetricCard drill-down", () => {
  it("fires onClick from the card body and from Enter/Space", () => {
    const onClick = vi.fn();
    render(<MetricCard label="Sales" value="100" onClick={onClick} />);
    const card = screen.getByRole("button");
    fireEvent.click(card);
    expect(onClick).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(card, { key: "Enter" });
    expect(onClick).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(card, { key: "A" });
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it("does not drill when the definition disclosure is used", () => {
    const onClick = vi.fn();
    render(
      <MetricCard
        label="Sales"
        value="100"
        onClick={onClick}
        footer={
          <details>
            <summary>How calculated?</summary>
            <p>definition text</p>
          </details>
        }
      />,
    );
    fireEvent.click(screen.getByText("How calculated?"));
    expect(onClick).not.toHaveBeenCalled();
  });

  it("is not focusable without onClick", () => {
    render(<MetricCard label="Sales" value="100" />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("OpKpiCell drill-down forwarding", () => {
  it("passes onClick through to the card", () => {
    const onClick = vi.fn();
    render(<OpKpiCell label="Income" value={1200} money onClick={onClick} />);
    fireEvent.click(screen.getByRole("button"));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

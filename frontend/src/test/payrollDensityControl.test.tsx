import { beforeEach, describe, expect, it } from "vitest";
import "@/i18n";
import { fireEvent, render, screen } from "@testing-library/react";

import { AppearanceProvider } from "@/context/AppearanceContext";
import { PayrollDensityControl } from "@/features/payroll";

function renderControl() {
  return render(
    <AppearanceProvider>
      <PayrollDensityControl />
    </AppearanceProvider>,
  );
}

describe("PayrollDensityControl", () => {
  beforeEach(() => {
    localStorage.clear();
    delete document.documentElement.dataset.density;
  });

  it("renders the three densities as a radiogroup with comfortable selected by default", () => {
    renderControl();
    const group = screen.getByRole("radiogroup");
    expect(group).toBeTruthy();
    const radios = screen.getAllByRole("radio");
    expect(radios.map((r) => r.textContent)).toEqual(["مضغوط", "متوازن", "واسع"]);
    expect(screen.getByRole("radio", { name: "متوازن" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("radio", { name: "مضغوط" }).getAttribute("aria-checked")).toBe("false");
  });

  it("writes the global density attribute", () => {
    renderControl();
    fireEvent.click(screen.getByRole("radio", { name: "مضغوط" }));
    expect(document.documentElement.dataset.density).toBe("compact");
    expect(screen.getByRole("radio", { name: "مضغوط" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("radio", { name: "متوازن" }).getAttribute("aria-checked")).toBe("false");
  });

  it("moves selection with the arrow keys (roving tabindex radiogroup)", () => {
    renderControl();
    const comfortable = screen.getByRole("radio", { name: "متوازن" });
    fireEvent.keyDown(comfortable, { key: "ArrowRight" });
    expect(document.documentElement.dataset.density).toBe("spacious");
    expect(screen.getByRole("radio", { name: "واسع" }).getAttribute("aria-checked")).toBe("true");
  });
});

import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

import { AppearanceTab } from "@/features/settings/personal/AppearanceTab";
import "@/i18n";

const setTheme = vi.fn(async () => ({ theme: "light" }));

vi.mock("@/context/AppearanceContext", () => ({
  ACCENTS: ["indigo", "violet", "cyan", "emerald", "gold"],
  DENSITIES: ["compact", "comfortable", "spacious"],
  MOTIONS: ["reduced", "normal", "rich"],
  useAppearance: () => ({
    accent: "indigo",
    density: "comfortable",
    motion: "normal",
    highContrast: false,
    setAccent: vi.fn(),
    setDensity: vi.fn(),
    setMotion: vi.fn(),
    setHighContrast: vi.fn(),
    reset: vi.fn(),
    prefersReducedMotion: false,
    canvasLuminance: 1,
  }),
}));

vi.mock("@/context/PreferencesContext", () => ({
  usePreferences: () => ({
    theme: "system",
    resolvedTheme: "dark",
    darkMode: true,
    setTheme,
  }),
}));

describe("AppearanceTab theme choice", () => {
  it("offers system beside light and dark, with system selected", () => {
    render(<AppearanceTab />);

    const radios = screen.getAllByRole("radio");
    const themeGroup = radios.filter((radio) =>
      /فاتح|داكن|حسب النظام/.test(radio.textContent ?? ""),
    );
    expect(themeGroup).toHaveLength(3);

    const system = themeGroup.find((radio) =>
      /حسب النظام/.test(radio.textContent ?? ""),
    );
    expect(system).toHaveAttribute("aria-checked", "true");
    // The currently painted resolution is named, so `system` never reads as
    // an unexplained third colour scheme.
    expect(screen.getByText(/النظام داكن حاليًا/)).toBeInTheDocument();
  });

  it("persists an explicit choice when another theme is picked", () => {
    render(<AppearanceTab />);

    const light = screen
      .getAllByRole("radio")
      .find(
        (radio) =>
          /فاتح/.test(radio.textContent ?? "") &&
          !/حسب النظام/.test(radio.textContent ?? ""),
      );
    expect(light).toBeDefined();
    fireEvent.click(light!);
    expect(setTheme).toHaveBeenCalledWith("light");
  });
});

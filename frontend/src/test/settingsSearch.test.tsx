import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

import { SaveBar, SettingsSearch } from "@/features/settings";
import "@/i18n";

const destinations = [
  {
    id: "shop-name",
    label: "اسم المنشأة",
    tab: "shop",
    fieldId: "settings-salon-name",
  },
  {
    id: "shop-phone",
    label: "رقم الهاتف",
    tab: "shop",
    fieldId: "settings-shop-phone",
  },
  { id: "tab-hours", label: "ساعات العمل", tab: "hours", fieldId: null },
];

describe("SettingsSearch combobox", () => {
  it("moves the active option with ArrowDown and opens it with Enter", () => {
    const onNavigate = vi.fn();
    render(
      <SettingsSearch
        destinations={destinations}
        placeholder="بحث"
        ariaLabel="بحث الإعدادات"
        noResultsLabel="لا نتائج"
        tabSuffix={(tab) => `في ${tab}`}
        onNavigate={onNavigate}
      />,
    );

    const input = screen.getByRole("combobox", { name: "بحث الإعدادات" });
    fireEvent.change(input, { target: { value: "ا" } });

    expect(screen.getByRole("listbox")).toBeInTheDocument();
    expect(input).toHaveAttribute(
      "aria-activedescendant",
      "settings-search-option-shop-name",
    );

    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input).toHaveAttribute(
      "aria-activedescendant",
      "settings-search-option-shop-phone",
    );

    fireEvent.keyDown(input, { key: "Enter" });
    expect(onNavigate).toHaveBeenCalledWith(destinations[1]);
  });

  it("closes on Escape without navigating", () => {
    const onNavigate = vi.fn();
    render(
      <SettingsSearch
        destinations={destinations}
        placeholder="بحث"
        ariaLabel="بحث الإعدادات"
        noResultsLabel="لا نتائج"
        tabSuffix={(tab) => tab}
        onNavigate={onNavigate}
      />,
    );
    const input = screen.getByRole("combobox", { name: "بحث الإعدادات" });
    fireEvent.change(input, { target: { value: "اسم" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(onNavigate).not.toHaveBeenCalled();
  });
});

describe("SaveBar", () => {
  it("shows the unsaved-field count and wires revert", () => {
    const onRevert = vi.fn();
    render(
      <SaveBar
        statusText="لديك تغييرات غير محفوظة"
        dirtyCount={3}
        canSave
        canRevert
        saving={false}
        onRevert={onRevert}
      />,
    );
    expect(screen.getByText(/3 حقول غير محفوظة/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "تراجع" }));
    expect(onRevert).toHaveBeenCalledTimes(1);
  });

  it("disables both actions while saving", () => {
    render(
      <SaveBar
        statusText="جاري الحفظ"
        canSave={false}
        canRevert={false}
        saving
        onRevert={() => {}}
      />,
    );
    expect(screen.getByRole("button", { name: /تراجع/ })).toBeDisabled();
    expect(
      screen.getByRole("button", { name: /حفظ بيانات المنشأة/ }),
    ).toBeDisabled();
  });
});

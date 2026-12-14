import { createRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Store } from "lucide-react";

import {
  SETTINGS_TABS,
  SettingsSection,
  SettingsSidebar,
} from "@/features/settings";
import "@/i18n";

describe("SettingsSection", () => {
  it("renders its heading, subtitle and fields under one labelled section", () => {
    render(
      <SettingsSection
        id="settings-section-identity"
        icon={Store}
        title="الهوية الرقمية"
        subtitle="الاسم والشعار والتواصل"
      >
        <div>حقل تجريبي</div>
      </SettingsSection>,
    );

    const section = screen.getByRole("region", { name: "الهوية الرقمية" });
    expect(section).toHaveAttribute("aria-labelledby", "settings-section-identity");
    expect(screen.getByText("الاسم والشعار والتواصل")).toBeInTheDocument();
    expect(screen.getByText("حقل تجريبي")).toBeInTheDocument();
  });
});

describe("SettingsSidebar", () => {
  it("renders grouped tabs with descriptions, dirty state and click routing", () => {
    const onSelect = vi.fn();
    const tabs = SETTINGS_TABS.filter((tab) => tab.id === "shop" || tab.id === "hours");

    render(
      <SettingsSidebar
        groupedTabs={[{ id: "business", labelKey: "settings.groupBusiness", tabs }]}
        activeTab="shop"
        isRtl
        tabIsDirty={(id) => id === "shop"}
        onSelect={onSelect}
        onTabKeyDown={() => {}}
        tabListRef={createRef<HTMLDivElement>()}
        labels={{
          tabsAria: "أقسام الإعدادات",
          unsavedBadge: "غير محفوظ",
          tabLabel: (tab) => tab.id,
          tabDescLabel: (tab) => tab.descKey ?? null,
          groupLabel: () => "المنشأة",
        }}
        search={{
          destinations: [],
          placeholder: "ابحث في الإعدادات...",
          ariaLabel: "ابحث في الإعدادات",
          noResultsLabel: "لا نتائج",
          clearLabel: "مسح البحث",
          tabSuffix: (tabId) => tabId,
          onNavigate: () => {},
        }}
      />,
    );

    const shopTab = screen.getByRole("tab", { name: /shop/ });
    const hoursTab = screen.getByRole("tab", { name: /hours/ });
    expect(shopTab).toHaveAttribute("aria-selected", "true");
    expect(hoursTab).toHaveAttribute("aria-selected", "false");
    // Description keys are rendered (desktop one-liner under the label).
    expect(screen.getByText("settings.tabShopDesc")).toBeInTheDocument();
    // Dirty tabs announce the unsaved badge to screen readers.
    expect(screen.getByText("غير محفوظ")).toBeInTheDocument();
    // Search carries the stable id the Ctrl+K shortcut focuses.
    expect(document.getElementById("settings-search-input")).not.toBeNull();

    fireEvent.click(hoursTab);
    expect(onSelect).toHaveBeenCalledWith("hours");
  });

  it("every settings tab carries a description key for the desktop nav", () => {
    for (const tab of SETTINGS_TABS) {
      expect(tab.descKey, `${tab.id} is missing descKey`).toMatch(/^settings\./);
    }
  });
});

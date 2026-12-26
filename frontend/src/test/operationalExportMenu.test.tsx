import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import i18n from "@/i18n";
import exportService from "@/services/exportService";
import { ReportsExportMenu } from "@/features/operational-reports";

vi.mock("@/services/exportService", () => ({
  default: {
    downloadExcel: vi.fn(),
    downloadPdf: vi.fn(),
  },
}));

// Radix menus call pointer-capture APIs that jsdom does not implement.
Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.releasePointerCapture ??= () => {};

const downloadExcel = vi.mocked(exportService.downloadExcel);
const downloadPdf = vi.mocked(exportService.downloadPdf);
const RANGE = { from: "2026-12-01", to: "2026-12-13" };

async function openMenu() {
  const trigger = screen.getByRole("button", { name: /تصدير/ });
  fireEvent.pointerDown(trigger);
  return waitFor(() => screen.getByRole("menu"));
}

beforeEach(async () => {
  vi.clearAllMocks();
  await i18n.changeLanguage("ar");
});

describe("ReportsExportMenu", () => {
  it("exports Excel over the current range from the menu", async () => {
    const onExportCsv = vi.fn();
    render(<ReportsExportMenu range={RANGE} onExportCsv={onExportCsv} />);
    await openMenu();

    fireEvent.click(screen.getByRole("menuitem", { name: /تقرير Excel/ }));

    expect(downloadExcel).toHaveBeenCalledWith(
      "/exports/reports/operational/excel",
      "operational_report",
      { from_date: RANGE.from, to_date: RANGE.to },
    );
    expect(downloadPdf).not.toHaveBeenCalled();
    expect(onExportCsv).not.toHaveBeenCalled();
  });

  it("calls the page CSV export when enabled", async () => {
    const onExportCsv = vi.fn();
    render(<ReportsExportMenu range={RANGE} onExportCsv={onExportCsv} />);
    await openMenu();

    fireEvent.click(screen.getByRole("menuitem", { name: /تصدير أداء الفريق/ }));

    expect(onExportCsv).toHaveBeenCalledTimes(1);
  });

  it("disables the CSV item when the page says so", async () => {
    const onExportCsv = vi.fn();
    render(
      <ReportsExportMenu
        range={RANGE}
        csvDisabled
        csvDisabledHint="المصدر غير متاح"
        onExportCsv={onExportCsv}
      />,
    );
    await openMenu();

    const item = screen.getByRole("menuitem", { name: /تصدير أداء الفريق/ });
    expect(item).toHaveAttribute("data-disabled", "");
    fireEvent.click(item);
    expect(onExportCsv).not.toHaveBeenCalled();
  });
});

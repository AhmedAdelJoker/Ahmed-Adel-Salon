import { describe, expect, it, vi } from "vitest";
import "@/i18n";
import { fireEvent, render, screen } from "@testing-library/react";
import i18n from "@/i18n";
import { BundleCard } from "@/features/product-bundles";
import { BundleFilters } from "@/features/product-bundles";
import { BundleStats } from "@/features/product-bundles";
import type { OfferRow } from "@/features/product-bundles/hooks/useProductBundles";

const t = (key: string, options?: Record<string, unknown>) =>
  options
    ? i18n.t(`owner:productBundles.${key}`, options)
    : i18n.t(`owner:productBundles.${key}`);

function offer(overrides: Partial<OfferRow> = {}): OfferRow {
  return {
    id: 1,
    name: "Hair Care Pack",
    name_ar: "باقة العناية بالشعر",
    description_ar: "شامبو وبلسم",
    offer_price: 90,
    original_price: 120,
    discount_percentage: 25,
    is_active: true,
    is_public: true,
    offer_products: [
      { id: 11, product_id: 5, product_name: "شامبو", quantity: 2 },
    ],
    ...overrides,
  };
}

describe("product bundle components", () => {
  it("BundleStats derives the four headline numbers from the offers", () => {
    render(
      <BundleStats
        offers={[
          offer({ id: 1, is_active: true, is_public: true, discount_percentage: 20 }),
          offer({
            id: 2,
            is_active: false,
            is_public: false,
            discount_percentage: 40,
          }),
        ]}
      />,
    );

    expect(screen.getByText(t("statTotal"))).toBeInTheDocument();
    expect(screen.getByText(t("statActive"))).toBeInTheDocument();
    expect(screen.getByText(t("statPublished"))).toBeInTheDocument();
    // 2 offers: 1 active, 1 published, average discount (20 + 40) / 2 = 30.
    expect(screen.getByText("30%")).toBeInTheDocument();
    expect(screen.getByText(t("statAvgDiscount"))).toBeInTheDocument();
  });

  it("BundleFilters is controlled and reports search and reset", () => {
    const onSearchChange = vi.fn();
    const onReset = vi.fn();
    const { rerender } = render(
      <BundleFilters
        searchTerm=""
        onSearchChange={onSearchChange}
        statusFilter="all"
        onStatusChange={vi.fn()}
        filteredCount={2}
        totalCount={5}
        hasActiveFilters={false}
        onReset={onReset}
      />,
    );

    fireEvent.change(screen.getByLabelText(t("searchAria")), {
      target: { value: "شامبو" },
    });
    expect(onSearchChange).toHaveBeenCalledWith("شامبو");
    expect(screen.queryByText(t("reset"))).not.toBeInTheDocument();

    rerender(
      <BundleFilters
        searchTerm="شامبو"
        onSearchChange={onSearchChange}
        statusFilter="all"
        onStatusChange={vi.fn()}
        filteredCount={2}
        totalCount={5}
        hasActiveFilters
        onReset={onReset}
      />,
    );
    fireEvent.click(screen.getByText(t("reset")));
    expect(onReset).toHaveBeenCalled();
    expect(
      screen.getByText(t("countLabel", { filtered: "2", total: "5" })),
    ).toBeInTheDocument();
  });

  it("BundleCard renders contents and routes every action", () => {
    const onEdit = vi.fn();
    const onDuplicate = vi.fn();
    const onDelete = vi.fn();
    const onToggleActive = vi.fn();
    const row = offer();
    render(
      <BundleCard
        offer={row}
        toggling={false}
        onEdit={onEdit}
        onDuplicate={onDuplicate}
        onDelete={onDelete}
        onToggleActive={onToggleActive}
      />,
    );

    expect(screen.getByText("باقة العناية بالشعر")).toBeInTheDocument();
    expect(screen.getByText("×2")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: t("archiveAria", { name: row.name_ar }) }));
    expect(onDelete).toHaveBeenCalledWith(row);
    fireEvent.click(screen.getByRole("button", { name: t("duplicateAria", { name: row.name_ar }) }));
    expect(onDuplicate).toHaveBeenCalledWith(row);
    fireEvent.click(screen.getByText(t("edit")));
    expect(onEdit).toHaveBeenCalledWith(row);
    fireEvent.click(screen.getByTitle(t("toggleDisable")));
    expect(onToggleActive).toHaveBeenCalledWith(row.id);
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import "@/i18n";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import i18n from "@/i18n";
import api from "@/services/api";
import { MergeCustomersDialog } from "@/features/customers";

vi.mock("react-hot-toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const group = {
  key: "name:ahmed adel",
  match_reason: "name_fuzzy",
  phone: "01000000001",
  customers: [
    {
      customer_id: 1,
      first_name: "Ahmed",
      last_name: "Adel",
      phone: "01000000001",
      second_phone: null,
      email: "target@example.com",
      notes: "target notes",
      visits_count: 3,
      lifetime_spend: 300,
      loyalty_points: 30,
      current_tier: "Bronze",
      created_at: "2026-01-01T10:00:00",
    },
    {
      customer_id: 2,
      first_name: "Ahmad",
      last_name: "Adel",
      phone: "01000000002",
      second_phone: "01000000003",
      email: "source@example.com",
      notes: "source notes",
      visits_count: 1,
      lifetime_spend: 100,
      loyalty_points: 10,
      current_tier: "Gold",
      created_at: "2026-02-01T10:00:00",
    },
  ],
};

describe("MergeCustomersDialog side-by-side field comparison", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await i18n.changeLanguage("ar");
    api.get = vi.fn().mockResolvedValue({
      data: { groups: [group], truncated: false },
    });
    api.post = vi.fn().mockResolvedValue({ data: {} });
  });

  it("shows every field per record and sends per-field source/target choices", async () => {
    const onMerged = vi.fn();
    render(
      <MergeCustomersDialog open onOpenChange={vi.fn()} onMerged={onMerged} />,
    );

    expect(await screen.findByText("target@example.com")).toBeTruthy();
    expect(screen.getByText("source@example.com")).toBeTruthy();
    expect(screen.getByText("target notes")).toBeTruthy();
    expect(screen.getByText("source notes")).toBeTruthy();
    expect(screen.getByText("نقاط الولاء")).toBeTruthy();
    expect(screen.getByText("ذهبي")).toBeTruthy();
    expect(screen.getByText("برونزي")).toBeTruthy();
    expect(screen.getByText(/اسم مشابه/)).toBeTruthy();

    // Choose source only for first_name + email; the rest keep their
    // non-empty default (target where it has a value, source otherwise).
    fireEvent.click(screen.getByRole("radio", { name: /Ahmad/ }));
    fireEvent.click(screen.getByRole("radio", { name: /source@example.com/ }));
    fireEvent.click(screen.getByRole("button", { name: /دمج الباقي مع المحدد/ }));

    // Shared ConfirmDialog opens first; nothing merges before confirmation.
    expect(api.post).not.toHaveBeenCalled();
    expect(screen.getByText(/سيتم دمج/)).toBeTruthy();
    const confirmButtons = screen.getAllByRole("button", {
      name: /دمج الباقي مع المحدد/,
    });
    fireEvent.click(confirmButtons[confirmButtons.length - 1]);

    await waitFor(() => expect(api.post).toHaveBeenCalled());
    // One atomic group request, not one POST per source (CUST-19).
    const [url, payload] = vi.mocked(api.post).mock.calls[0];
    expect(url).toBe("/customers/merge-group");
    expect(payload).toMatchObject({ target_customer_id: 1 });
    const merges = (
      payload as {
        merges: Array<{
          source_customer_id: number;
          field_choices: Record<string, string>;
        }>;
      }
    ).merges;
    expect(merges).toHaveLength(1);
    expect(merges[0].source_customer_id).toBe(2);
    const fieldChoices = merges[0].field_choices;
    expect(fieldChoices.email).toBe("source");
    expect(fieldChoices.first_name).toBe("source"); // from attempted per-field click when available
    expect(fieldChoices.last_name).toBe("target");
    expect(fieldChoices.phone).toBe("target");
    // The target's second phone is empty, so the non-empty duplicate wins by
    // default instead of silently discarding it (CUST-20).
    expect(fieldChoices.second_phone).toBe("source");
    expect(fieldChoices.notes).toBe("target");
    expect(onMerged).toHaveBeenCalled();
  });

  it("shows how many groups are displayed out of the total (CUST-10)", async () => {
    api.get = vi.fn().mockResolvedValue({
      data: { groups: [group], truncated: true, total_groups: 7 },
    });
    render(
      <MergeCustomersDialog open onOpenChange={vi.fn()} onMerged={vi.fn()} />,
    );

    expect(await screen.findByText("معروض 1 من 7")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "عرض المزيد" }),
    ).toBeTruthy();
  });

  it("surfaces a truncated duplicate scan (CUST-29)", async () => {
    api.get = vi.fn().mockResolvedValue({
      data: { groups: [group], truncated: true },
    });
    render(
      <MergeCustomersDialog open onOpenChange={vi.fn()} onMerged={vi.fn()} />,
    );

    expect(
      await screen.findByText(
        "قائمة المجموعات مختصرة — توجد مجموعات تكرار إضافية لم تُعرض.",
      ),
    ).toBeTruthy();
    // The scan can be widened without closing the dialog.
    expect(
      screen.getByRole("button", { name: "عرض المزيد" }),
    ).toBeTruthy();
  });
});

import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { DndContext } from "@dnd-kit/core";
import { BoardColumn } from "@/features/reception";
import { COLUMNS } from "@/features/reception/constants";
import type { ReceptionAppointment } from "@/features/reception/types";

/**
 * BoardColumn windowed rendering: below the threshold every card mounts
 * directly; above it the TanStack Virtual spacer takes over and only the
 * visible window of rows is in the DOM. jsdom has no layout, so the
 * virtualizer's scroll viewport measures 0 — the assertions therefore
 * check *which path* rendered (spacer present/absent), not pixel counts.
 */

const noop = () => {};

// The card reads the signed-in role to hide actions the server refuses.
vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, role: "owner" } }),
}));

function makeItems(count: number): ReceptionAppointment[] {
  return Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    customer_name: `عميل اختبار ${i + 1}`,
    customer_phone: "01000000000",
    status: "waiting",
    appointment_date: "2026-12-07",
    appointment_time: "10:00:00",
    barber_name: "خبير اختبار",
    total_estimated_price: 100,
    total_estimated_duration_minutes: 30,
    services: [],
  }));
}

function renderColumn(items: ReceptionAppointment[], colIndex = 0) {
  return render(
    <DndContext onDragEnd={() => {}}>
      <BoardColumn
        col={COLUMNS[colIndex]}
        items={items}
        loading={false}
        now={Date.now()}
        draggingId={null}
        dropCol={null}
        onEdit={noop}
        onCancel={noop}
        onReassign={noop}
        onUpdateStatus={noop}
        onOpenDetails={noop}
      />
    </DndContext>,
  );
}

describe("BoardColumn virtualization threshold", () => {
  it("renders all cards directly below the threshold", () => {
    const { container } = renderColumn(makeItems(3));
    expect(container.textContent).toContain("عميل اختبار 1");
    expect(container.textContent).toContain("عميل اختبار 3");
    // Waiting cards surface duration/price inline (meta line), not only
    // inside the details drawer.
    expect(container.textContent).toMatch(/دقيقة|details\.minutes/);
    // The waiting column groups pending/confirmed/waiting, so the card
    // states the explicit queue status.
    expect(container.textContent).toMatch(/في الانتظار|card\.status_waiting/);
    // Booked time stays visible (now in the badges row under the name).
    expect(container.textContent).toContain("10:00");
    expect(container.querySelector('[data-testid="board-virtual-spacer"]')).toBeNull();
  });

  it("vertical stages render name, time and meta in stacked sections", () => {
    const items = makeItems(2).map((a) => ({
      ...a,
      status: "in_progress",
      started_at: "2026-12-07T17:58:00Z",
    }));
    const { container } = renderColumn(items, 1);
    expect(container.textContent).toContain("عميل اختبار 1");
    expect(container.textContent).toContain("خبير اختبار");
    expect(container.textContent).toMatch(/دقيقة|details\.minutes/);
    expect(container.querySelector('[data-testid="board-virtual-spacer"]')).toBeNull();
  });

  it("switches to the virtualized spacer above the threshold", () => {
    const onError = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const { container } = renderColumn(makeItems(105));
      expect(container.querySelector('[data-testid="board-virtual-spacer"]')).not.toBeNull();
    } finally {
      onError.mockRestore();
    }
  });
});

/** The walk-in queue panel exposes the ticket lifecycle the API offers. */
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

import "@/i18n";

import { WalkInQueuePanel } from "@/features/reception";
import type { WalkInQueueEntry } from "@/features/reception";

const barbers = [{ id: 7, display_name: "Barber Seven" }] as never;

function entry(overrides: Partial<WalkInQueueEntry> = {}): WalkInQueueEntry {
  return {
    id: 1,
    ticket_no: "T-001",
    status: "waiting",
    customer_name: "عميل",
    service_name: "قص",
    ...overrides,
  };
}

function renderPanel(
  entries: WalkInQueueEntry[],
  canManage = true,
  busyId: number | null = null,
) {
  const handlers = {
    onCall: vi.fn(),
    onAssign: vi.fn(),
    onStart: vi.fn(),
    onConvert: vi.fn(),
    onCancel: vi.fn(),
  };
  render(
    <WalkInQueuePanel
      entries={entries}
      barbers={barbers}
      canManage={canManage}
      busyId={busyId}
      {...handlers}
    />,
  );
  return handlers;
}

describe("WalkInQueuePanel", () => {
  it("offers call/assign/cancel for a waiting ticket", () => {
    renderPanel([entry()]);
    expect(screen.getByText("نداء")).toBeTruthy();
    expect(screen.getByText("تعيين")).toBeTruthy();
    expect(screen.getByText("إلغاء")).toBeTruthy();
    expect(screen.queryByText("بدء الخدمة")).toBeNull();
    expect(screen.queryByText("تحويل إلى جلسة")).toBeNull();
  });

  it("offers start/convert for a called ticket with a provider", () => {
    renderPanel([entry({ status: "called", assigned_employee_id: 7 })]);
    expect(screen.getByText("بدء الخدمة")).toBeTruthy();
    const convert = screen.getByText("تحويل إلى جلسة").closest("button");
    expect(convert?.disabled).toBe(false);
  });

  it("blocks convert without an assigned provider", () => {
    renderPanel([entry({ status: "in_service" })]);
    const convert = screen.getByText("تحويل إلى جلسة").closest("button");
    expect(convert?.disabled).toBe(true);
  });

  it("hides every action from a role that cannot manage the queue", () => {
    renderPanel([entry()], false);
    expect(screen.queryByText("نداء")).toBeNull();
    expect(screen.queryByText("إلغاء")).toBeNull();
  });

  it("renders nothing for an empty queue", () => {
    const { container } = render(
      <WalkInQueuePanel
        entries={[]}
        barbers={barbers}
        canManage
        onCall={vi.fn()}
        onAssign={vi.fn()}
        onStart={vi.fn()}
        onConvert={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(container.firstChild).toBeNull();
  });
});

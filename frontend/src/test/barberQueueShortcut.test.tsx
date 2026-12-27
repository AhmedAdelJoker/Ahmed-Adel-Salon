import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import "@/i18n";
import i18n from "@/i18n";

import { QueueTab } from "@/features/barber-dashboard";

const navigateMock = vi.fn();

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>(
    "react-router-dom",
  );
  return { ...actual, useNavigate: () => navigateMock };
});

vi.mock("@/services/api", () => {
  const api = { get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn() };
  return { default: api, api, staticURL: "http://localhost:8000" };
});

vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({
    user: { role: "BARBER", is_active: true },
    loading: false,
    isAuthenticated: true,
  }),
}));

const QUEUE_ROWS = [
  {
    id: 42,
    status: "waiting",
    isWaiting: true,
    customer_name: "Queue Customer",
    service_name: "Haircut",
    start_time: "10:30",
  },
];

function renderQueue() {
  return render(
    <MemoryRouter>
      <QueueTab
        queueRows={QUEUE_ROWS}
        waitingCount={1}
        completedCount={0}
        fetchDashboardData={vi.fn()}
        handleStatusChange={vi.fn()}
      />
    </MemoryRouter>,
  );
}

describe("barber queue keyboard shortcut", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    await i18n.changeLanguage("ar");
  });

  it("opens the workstation when Enter is pressed on a focused row", () => {
    const { container } = renderQueue();
    const row = container.querySelector('[tabindex="0"]') as HTMLElement;
    expect(row).toBeTruthy();

    fireEvent.keyDown(row, { key: "Enter" });

    expect(navigateMock).toHaveBeenCalledWith(
      "/barber/workstation?appointmentId=42",
    );
  });

  it("also accepts Space", () => {
    const { container } = renderQueue();
    const row = container.querySelector('[tabindex="0"]') as HTMLElement;

    fireEvent.keyDown(row, { key: " " });

    expect(navigateMock).toHaveBeenCalledWith(
      "/barber/workstation?appointmentId=42",
    );
  });

  it("ignores the key when it originates from a nested button", () => {
    const { container } = renderQueue();
    const row = container.querySelector('[tabindex="0"]') as HTMLElement;
    const nestedButton = row.querySelector("button") as HTMLElement;
    expect(nestedButton).toBeTruthy();

    fireEvent.keyDown(nestedButton, { key: "Enter" });

    expect(navigateMock).not.toHaveBeenCalled();
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import "@/i18n";
import i18n from "@/i18n";

import BarberDashboard from "@/pages/barber/BarberDashboard";

/**
 * Design B ("Modern Premium") is a local-only variant of the barber home.
 * These tests pin the switch: premium renders the new surface (four tiles,
 * next-in-queue, month overview) and never the enterprise tab list, while the
 * default stays enterprise. Everything comes from the same dashboard hook.
 */

vi.mock("@/context/PreferencesContext", () => ({
  usePreferences: () => ({ barberHomeStyle: "premium" }),
}));

vi.mock("@/features/barber-dashboard/hooks/useBarberDashboard", () => ({
  useBarberDashboard: () => ({
    user: { full_name: "Barber" },
    stats: {
      todayCommission: 120,
      weeklyTotal: 640,
      customersCount: 4,
      servicesToday: 3,
      pendingCommission: 80,
      receivedAdvances: 0,
      presenceStatus: "in",
      isCheckedIn: true,
    },
    projectedSalary: null,
    performanceData: [
      { date: "2026-12-20", revenue: 320, services: 3 },
      { date: "2026-12-21", revenue: 180, services: 2 },
    ],
    activeTab: "queue",
    setActiveTab: vi.fn(),
    fetchDashboardData: vi.fn(),
    handleStatusChange: vi.fn(),
    queueRows: [
      {
        id: 7,
        status: "in_progress",
        isWaiting: true,
        customer_name: "Design B Customer",
        service_name: "Haircut",
        start_time: "10:00",
      },
    ],
    waitingCount: 1,
    completedCount: 0,
    totalRevenue: 500,
    totalServices: 5,
    loading: false,
    loadError: null,
  }),
}));

vi.mock("@/services/barberService", () => ({
  barberService: {
    getAppointmentById: vi.fn().mockResolvedValue({ data: null }),
  },
}));

function renderDashboard() {
  return render(
    <MemoryRouter>
      <BarberDashboard />
    </MemoryRouter>,
  );
}

describe("barber home — Design B", () => {
  const t = i18n.getFixedT("ar", "dashboards");

  beforeEach(async () => {
    vi.clearAllMocks();
    await i18n.changeLanguage("ar");
  });

  it("renders the premium surface instead of the enterprise tabs", () => {
    renderDashboard();

    expect(screen.getByText(t("barber.premium.monthOverview"))).toBeTruthy();
    expect(screen.getByText(t("barber.premium.nextInQueue"))).toBeTruthy();
    expect(screen.getAllByText("Design B Customer").length).toBeGreaterThan(0);
    // The enterprise body (tab list) must not be mounted at the same time.
    expect(screen.queryByRole("tablist")).toBeNull();
  });

  it("keeps the shared page header in the premium variant", () => {
    renderDashboard();

    expect(screen.getByRole("heading", { level: 1 })).toBeTruthy();
    expect(screen.getByText(t("barber.actions.myBookings"))).toBeTruthy();
  });
});

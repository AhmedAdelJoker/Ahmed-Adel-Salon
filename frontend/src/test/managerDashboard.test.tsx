import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

import ManagerDashboard from "@/pages/manager/ManagerDashboard";
import "@/i18n";

vi.mock("@/services/dashboardService", () => ({
  dashboardService: { managerSummary: vi.fn() },
}));
vi.mock("@/services/barberService", () => ({
  barberService: { list: vi.fn() },
}));
// The attention queue owns its own request; the dashboard test is about the
// roster contract, so it is stubbed rather than mocked at the HTTP layer.
vi.mock("@/features/cashbox", () => ({
  NeedsAttention: () => <div>needs-attention</div>,
}));
vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ user: { role: "MANAGER" } }),
}));

const { dashboardService } = await import("@/services/dashboardService");
const { barberService } = await import("@/services/barberService");

const summaryMock = dashboardService.managerSummary as ReturnType<typeof vi.fn>;
const listMock = barberService.list as ReturnType<typeof vi.fn>;

const summary = {
  active_barbers: 2,
  today_appointments: 1,
  open_shifts: 0,
  operational_efficiency: 50,
  pending_approvals: 3,
};

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <ManagerDashboard />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  summaryMock.mockResolvedValue(summary);
});

describe("Manager dashboard roster", () => {
  it("renders the camelCase contract GET /barbers actually returns", async () => {
    // Regression: the page read full_name/is_active/commission_rate while the
    // endpoint serializes fullName/isActive/commissionRate, so every row
    // showed "غير محدد / غير متصل / 0%".
    listMock.mockResolvedValue({
      items: [
        {
          id: 7,
          fullName: "سارة حسن",
          displayName: null,
          jobTitle: "barber",
          isActive: true,
          commissionRate: "20",
          hireDate: "2025-03-04T00:00:00",
        },
      ],
      total: 1,
    });

    renderPage();

    expect(await screen.findByText("سارة حسن")).toBeInTheDocument();
    expect(screen.getByText("20%")).toBeInTheDocument();
    expect(screen.queryByText("غير محدد")).not.toBeInTheDocument();
  });

  it("shows the shared empty state when there is no staff", async () => {
    listMock.mockResolvedValue({ items: [], total: 0 });

    renderPage();

    expect(await screen.findByText("لا يوجد طاقم مسجل")).toBeInTheDocument();
  });
});

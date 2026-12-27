from datetime import datetime
from pydantic import BaseModel, Field, Field


class DashboardLatestInvoiceRead(BaseModel):
    id: int
    invoice_no: str
    customer_name: str
    total_amount: float
    issued_at: datetime


class DashboardLatestActivityRead(BaseModel):
    id: int
    action: str
    description: str | None = None
    created_at: datetime


class DashboardWidgetsRead(BaseModel):
    unread_notifications: int
    completed_unpaid: int
    latest_invoices: list[DashboardLatestInvoiceRead]
    latest_activities: list[DashboardLatestActivityRead]
    top_barber: dict
    top_service: dict


# --------------------------------------------------------------------------- #
# Role dashboard contracts (Phase 1).
#
# The five role dashboards used to consume untyped dicts, so a renamed key on
# either side compiled fine and rendered zeros (the manager page read fields
# the endpoint never sent). These models pin the wire shape: `response_model`
# on the endpoints both documents and validates, and the defaults mirror the
# "missing is zero, unmeasurable is null" rule the pages already render.
# --------------------------------------------------------------------------- #
class ManagerSummaryRead(BaseModel):
    active_barbers: int = 0
    today_appointments: int = 0
    completed_today: int = 0
    open_shifts: int = 0
    operational_efficiency: float | None = None
    pending_discounts: int = 0
    pending_adjustments: int = 0
    pending_approvals: int = 0
    today_revenue: float = 0
    today_invoices_count: int = 0
    # Legacy all-time keys, kept for existing consumers.
    appointmentsCount: int = 0
    activeSessionsCount: int = 0
    productsCount: int = 0
    notificationsCount: int = 0
    totalRevenue: float = 0


class CashierSummaryRead(BaseModel):
    customers_count: int = 0
    today_appointments: int = 0
    invoices_count: int = 0
    low_stock_count: int = 0
    today_sales: float = 0
    today_expenses: float = 0
    todayCancellationsCount: int = 0
    cancellationRate: float = 0
    has_open_shift: bool = False
    current_shift_id: int | None = None
    present_employees_count: int = 0
    waiting_customers: int = 0


class OwnerSummaryRead(BaseModel):
    customersCount: int = 0
    appointmentsCount: int = 0
    sessionsCount: int = 0
    productsCount: int = 0
    invoicesCount: int = 0
    notificationsCount: int = 0
    totalRevenue: float = 0


class BarberCommitmentRead(BaseModel):
    absence_days: int = 0
    late_hours: float = 0


class BarberStatsRead(BaseModel):
    services_today: int = 0
    total_customers: int = 0
    commission_rate: str = ""
    earned_commission: float = 0
    received_advances: float = 0
    net_due: float = 0
    presence_status: str | None = None
    is_checked_in: bool = False
    last_presence_at: datetime | None = None
    commitment: BarberCommitmentRead = BarberCommitmentRead()


class OwnerDashboardStatsFields(BaseModel):
    todayRevenue: float = 0
    todayExpenses: float = 0
    netProfit: float = 0
    todayAppointments: int = 0
    avgInvoice: float = 0
    monthGoal: float | None = None
    monthlyGrowth: float | None = None
    unconfirmedRevenue: float = 0          # legacy (may be negative)
    collectedRevenue: float = Field(0, alias="collectedRevenue")             # paid amount in period
    pendingRevenue: float = Field(0, alias="pendingRevenue")               # open balance (>=0)
    overpaidRevenue: float = Field(0, alias="overpaidRevenue")              # credits/overpayments (>=0)
    collectionEfficiency: float | None = None
    pendingExpenses: float = Field(0, alias="pendingExpenses")              # expenses with status=pending_audit
    occupancy: int | None = None
    # Trends are `null` when there is no measurable previous window (zero
    # baseline or a failed comparison). `0` would render as "flat", which
    # is a measurement this endpoint did not make.
    todayRevenueTrend: int | None = None
    todayExpensesTrend: int | None = None
    netProfitTrend: int | None = None
    todayAppointmentsTrend: int | None = None
    avgInvoiceTrend: int | None = None
    occupancyTrend: int | None = None
    # `None` when the count query failed -- distinct from a measured 0,
    # which the UI renders differently ("—" vs "0").
    newCustomersThisWeek: int | None = None

    class Config:
        populate_by_name = True


class WeeklyDataRowRead(BaseModel):
    # `name` is the legacy server-localized (Arabic) label; `date` is the ISO
    # day the frontend localizes with Intl.DateTimeFormat.
    name: str = ""
    revenue: float = 0
    appointments: int = 0
    date: str = ""  # ISO date string for the period series

    class Config:
        populate_by_name = True


class ServiceDistributionSliceRead(BaseModel):
    name: str = ""
    value: float = 0


class OwnerDashboardStatsRead(BaseModel):
    stats: OwnerDashboardStatsFields = OwnerDashboardStatsFields()
    weekly_data: list[WeeklyDataRowRead] = []
    service_distribution: list[ServiceDistributionSliceRead] = []


class OperatingDailyPointRead(BaseModel):
    date: str = ""
    revenue: float = 0
    appointments: int = 0
    is_today: bool = False


class OperatingTopBarberRead(BaseModel):
    id: int = 0
    name: str = ""
    invoices: int = 0
    revenue: float = 0


class OperatingTopServiceRead(BaseModel):
    name: str = ""
    count: int = 0
    revenue: float = 0


class OperatingOpenShiftRead(BaseModel):
    id: int = 0
    user_id: int = 0
    opening_cash: float = 0
    opened_at: str | None = None
    hours_open: float | None = None
    overdue: bool = False


class OperatingDayStatusRead(BaseModel):
    now: str = ""
    is_open: bool = False
    open_shift: OperatingOpenShiftRead | None = None
    last_closed_at: str | None = None
    last_closing_cash: float | None = None


class OperatingCancellationsRead(BaseModel):
    count: int = 0
    total: int = 0
    rate: float | None = None


class OperatingSummaryRead(BaseModel):
    daily: list[OperatingDailyPointRead] | None = None
    previous_window_average: float | None = None
    top_barbers: list[OperatingTopBarberRead] | None = None
    top_services: list[OperatingTopServiceRead] | None = None
    day_status: OperatingDayStatusRead | None = None
    cancellations: OperatingCancellationsRead | None = None
    generated_at: str = ""
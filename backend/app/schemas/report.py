from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field, field_serializer
from typing import Optional


class _DecimalAsFloatModel(BaseModel):
    """Money is Decimal inside; JSON carries plain numbers (never strings)."""

    @field_serializer("*", when_used="json")
    def _serialize_decimal(self, value):
        return float(value) if isinstance(value, Decimal) else value
from datetime import date


class EmployeePerformanceItem(_DecimalAsFloatModel):
    employee_id: int
    employee_name: str
    job_title: Optional[str] = None
    sales: Decimal = Field(ge=0, description="إجمالي المبيعات")
    commission: Decimal = Field(ge=0, description="إجمالي العمولة")
    service_count: int = Field(ge=0, description="عدد الخدمات")
    invoice_count: int = Field(ge=0, description="عدد الفواتير")
    avg_ticket: Decimal = Field(ge=0, description="متوسط الفاتورة")
    top_service_name: Optional[str] = None
    commission_rate: Optional[float] = None


class EmployeePerformanceResponse(BaseModel):
    items: list[EmployeePerformanceItem]
    total: int
    page: int = Field(ge=1)
    page_size: int = Field(ge=1, le=200)
    summary: "EmployeePerformanceSummary"


class EmployeePerformanceSummary(_DecimalAsFloatModel):
    total_sales: Decimal = Field(ge=0)
    total_commission: Decimal = Field(ge=0)
    total_services: int = Field(ge=0)
    total_invoices: int = Field(ge=0)
    employee_count: int = Field(ge=0)
    avg_sales_per_employee: Decimal = Field(ge=0)


class TopBarberRead(_DecimalAsFloatModel):
    barber_id: int | None = None
    barber_name: str
    sessions_count: int = 0
    total_revenue: Decimal = Decimal("0")


class TopServiceRead(_DecimalAsFloatModel):
    service_id: int | None = None
    service_name: str
    sessions_count: int = 0
    total_revenue: Decimal = Decimal("0")


class PaymentMethodBreakdownRead(_DecimalAsFloatModel):
    payment_method: str
    total_amount: Decimal = Decimal("0")


class ReportOverviewRead(_DecimalAsFloatModel):
    total_revenue: Decimal = Decimal("0")
    total_invoices: int = 0
    average_invoice: Decimal = Decimal("0")
    done_sessions: int = 0

    top_barbers: list[TopBarberRead] = []
    top_services: list[TopServiceRead] = []
    payment_methods: list[PaymentMethodBreakdownRead] = []


# --------------------------------------------------------------------------- #
# /reports/operational + /reports/operational/ledger
#
# The operational cockpit used to have no response model: the endpoint
# returned a free dict and the frontend compensated with snake/camel
# fallbacks. A backend rename then turned into a confident zero on screen.
# These models are the single written contract; the TS DTO in
# frontend/src/features/operational-reports/apiTypes.ts mirrors them.
# --------------------------------------------------------------------------- #
class OperationalRangeRead(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    from_: str = Field(alias="from")
    to: str


class OperationalNamedAmountRead(BaseModel):
    key: str
    label_key: str
    value: float


class OperationalCashDayRead(BaseModel):
    date: str
    label: str
    income: float
    expenses: float
    net: float


class OperationalLedgerRowRead(BaseModel):
    id: int | str
    date: str
    time: str
    note: str
    category: str
    type: str
    type_label_key: str
    direction: str
    amount: float
    method: str
    method_label_key: str
    reference_no: str
    voided: bool


class OperationalCashSectionRead(BaseModel):
    income: float
    expenses: float
    net: float
    margin_pct: float
    owner_deposits: float
    owner_withdrawals: float
    internal_net: float
    voided_count: int
    voided_value: float
    timeline: list[OperationalCashDayRead]
    categories: list[OperationalNamedAmountRead]
    methods: list[OperationalNamedAmountRead]
    rows: list[OperationalLedgerRowRead]
    truncated: bool
    fetched: int
    total: int


class OperationalInvoiceDayRead(BaseModel):
    date: str
    label: str
    revenue: float
    count: int


class OperationalServiceRankRead(BaseModel):
    id: int | None
    name: str
    count: float | int
    revenue: float


class OperationalStaffRankRead(BaseModel):
    id: int | None
    name: str
    revenue: float
    services: float | int
    invoices: int
    commission: float
    avg_ticket: float


class OperationalInvoicesSectionRead(BaseModel):
    count: int
    revenue: float
    gross_revenue: float
    discount: float
    tax: float
    product_count: float | int
    product_revenue: float
    unattributed_revenue: float
    bridge_difference: float
    avg_ticket: float
    customers: int
    services: float | int
    voided: int
    voided_value: float
    timeline: list[OperationalInvoiceDayRead]
    service_ranking: list[OperationalServiceRankRead]
    staff_ranking: list[OperationalStaffRankRead]
    payment_methods: list[OperationalNamedAmountRead]
    truncated: bool
    fetched: int
    total: int


class OperationalHourCountRead(BaseModel):
    hour: str
    count: int


class OperationalStatusCountRead(BaseModel):
    status: str
    count: int


class OperationalAppointmentsSectionRead(BaseModel):
    booked: int
    completed: int
    cancelled: int
    no_show: int
    scheduled: int
    completion_pct: float
    attendance_pct: float
    cancelled_pct: float
    no_show_pct: float
    by_hour: list[OperationalHourCountRead]
    by_status: list[OperationalStatusCountRead]
    truncated: bool


class OperationalPreviousRead(BaseModel):
    cash: OperationalCashSectionRead | None = None
    invoices: OperationalInvoicesSectionRead | None = None


class OperationalTargetRead(BaseModel):
    monthly_target: float
    range_revenue: float
    pct: float | None
    expected_pct: float | None
    pace_delta_pct: float | None
    in_single_month: bool


class OperationalFailuresRead(BaseModel):
    cash: bool = False
    invoices: bool = False
    appointments: bool = False
    previous_cash: bool = False
    previous_invoices: bool = False


class OperationalReportRead(BaseModel):
    range: OperationalRangeRead
    previous_range: OperationalRangeRead | None = None
    cash: OperationalCashSectionRead | None = None
    invoices: OperationalInvoicesSectionRead | None = None
    appointments: OperationalAppointmentsSectionRead | None = None
    previous: OperationalPreviousRead | None = None
    target: OperationalTargetRead
    failures: OperationalFailuresRead


class OperationalLedgerRead(BaseModel):
    items: list[OperationalLedgerRowRead]
    total: int
    page: int
    page_size: int
    voided_count: int
    voided_value: float


class CustomerCohortRead(BaseModel):
    """One monthly cohort: customers whose first real invoice fell in `cohort`."""

    cohort: str  # YYYY-MM, salon month
    size: int
    # Share (%) of the cohort with an invoice n months later; index 0 is the
    # cohort month itself and is always 100.
    retention: list[float]


class CustomerCohortsRead(BaseModel):
    cohorts: list[CustomerCohortRead]
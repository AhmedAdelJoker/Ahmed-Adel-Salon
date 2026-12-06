from decimal import Decimal

from pydantic import BaseModel, Field, field_serializer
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
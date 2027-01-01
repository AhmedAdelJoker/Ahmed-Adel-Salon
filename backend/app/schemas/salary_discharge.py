from datetime import datetime
from decimal import Decimal
from typing import List, Optional

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from app.schemas.payroll import PayrollRead


class SalaryDischargeCreate(BaseModel):
    month: int = Field(ge=1, le=12)
    year: int
    employee_ids: Optional[List[int]] = None
    notes: Optional[str] = None

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class SalaryDischargeItemRead(BaseModel):
    id: int
    payroll_record_id: Optional[int] = None
    employee_id: int
    employee_name_snapshot: str
    role_snapshot: Optional[str] = None
    base_salary: Decimal
    commission_amount: Decimal
    bonus_amount: Decimal
    deduction_amount: Decimal
    advance_amount: Decimal
    net_salary: Decimal
    departure_day: Optional[int] = None
    days_worked_in_month: int
    payroll_record_status: Optional[str] = None
    created_at: Optional[datetime] = None

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, from_attributes=True)


class SalaryDischargeRead(BaseModel):
    id: int
    month: int
    year: int
    status: str
    notes: Optional[str] = None
    approved_by: Optional[str] = None
    approved_at: Optional[datetime] = None
    created_by: Optional[str] = None
    items: List[SalaryDischargeItemRead] = []
    total_net_salary: Decimal = Decimal("0.00")

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, from_attributes=True)


class SalaryDischargePayResult(BaseModel):
    discharge_id: int
    paid_count: int
    total_amount: Decimal

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class SalaryDischargePayItemResult(BaseModel):
    id: int
    payroll_record_id: int
    expense_id: Optional[int] = None

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class SalaryDischargePayOutcome(BaseModel):
    ok: bool
    paid_count: int
    total_amount: Decimal
    failed_ids: List[int] = []

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


# Compatible with the payroll response contract used by `payrollService`.
DischargePayroll = PayrollRead

from datetime import datetime
from decimal import Decimal
from typing import List, Optional

from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import Column, DateTime, ForeignKey, Integer, Numeric, String, UniqueConstraint, CheckConstraint
from sqlalchemy.orm import Session, relationship
from sqlalchemy.sql import func

from app.core.clock import utc_now_naive
from app.db.base_class import Base


class SalaryDischarge(Base):
    """A month's employee discharges: "كشف الاستحقاقات" for the payroll screen.

    One discharge = one (month, year) batch, always removable while still in
    `draft`. The sheet is the source of truth for the monthly view: the page
    reads `items`, the pay button pays their linked payroll records.
    """

    __tablename__ = "salary_discharges"
    __table_args__ = (
        UniqueConstraint("month", "year"),
        CheckConstraint("month BETWEEN 1 AND 12", name="ck_salary_discharges_month"),
        CheckConstraint("year BETWEEN 2000 AND 2100", name="ck_salary_discharges_year"),
        CheckConstraint(
            "status IN ('draft', 'approved', 'paid', 'cancelled')",
            name="ck_salary_discharges_status",
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    month = Column(Integer, nullable=False, index=True)
    year = Column(Integer, nullable=False, index=True)
    status = Column(String(20), nullable=False, default="draft", index=True)
    created_by_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    approved_by_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    approved_at = Column(DateTime(timezone=True), nullable=True)
    notes = Column(String(500), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), onupdate=utc_now_naive, server_default=func.now(), nullable=False)

    items = relationship("SalaryDischargeItem", back_populates="discharge")
    creator = relationship("User", foreign_keys=[created_by_id])
    approver = relationship("User", foreign_keys=[approved_by_id])


class SalaryDischargeItem(Base):
    """One employee's line in a discharge: every Egyptian breakdown + net."""

    __tablename__ = "salary_discharge_items"
    __table_args__ = (
        # One line per employee per sheet, and a payroll record can be
        # claimed by only one sheet line — otherwise a discharge could
        # double-pay the same payslip.
        UniqueConstraint("discharge_id", "employee_id", name="uq_discharge_items_discharge_employee"),
        UniqueConstraint("payroll_record_id", name="uq_discharge_items_payroll_record"),
    )

    id = Column(Integer, primary_key=True, index=True)
    discharge_id = Column(Integer, ForeignKey("salary_discharges.id"), nullable=False, index=True)
    payroll_record_id = Column(Integer, ForeignKey("payroll_records.id"), nullable=True, index=True)
    employee_id = Column(Integer, ForeignKey("employees.id"), nullable=False, index=True)
    employee_name_snapshot = Column(String(255), nullable=False)
    role_snapshot = Column(String(100), nullable=True)

    base_salary = Column(Numeric(10, 2), nullable=False, default=Decimal("0"))
    commission_amount = Column(Numeric(10, 2), nullable=False, default=Decimal("0"))
    bonus_amount = Column(Numeric(10, 2), nullable=False, default=Decimal("0"))
    deduction_amount = Column(Numeric(10, 2), nullable=False, default=Decimal("0"))
    advance_amount = Column(Numeric(10, 2), nullable=False, default=Decimal("0"))
    net_salary = Column(Numeric(10, 2), nullable=False, default=Decimal("0"))

    # Egyptian-style mid-month discharge details. `days_worked_in_month` is 0
    # for whole-month discharges and the departure date for the day an
    # employee left; it drives the proportional base for resignations.
    departure_day = Column(Integer, nullable=True)
    days_worked_in_month = Column(Integer, nullable=False, default=0)

    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), onupdate=utc_now_naive, server_default=func.now(), nullable=False)

    discharge = relationship("SalaryDischarge", back_populates="items")
    payroll_record = relationship("PayrollRecord")
    employee = relationship("Employee")

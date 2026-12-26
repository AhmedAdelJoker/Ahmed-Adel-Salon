from datetime import datetime
from decimal import Decimal

from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import Column, Index, Integer, String, Numeric, Text, DateTime, ForeignKey, Boolean
from sqlalchemy.sql import func
from sqlalchemy.orm import relationship
from app.db.base_class import Base

class SalaryAdvance(Base):
    __tablename__ = "salary_advances"

    __table_args__ = (
        # `/barber/stats` sums advances with
        # `employee_id = ? AND is_deducted = false`. Both are equalities, so both
        # belong at the front of the key rather than `is_deducted` being left as
        # a residual filter.
        Index("ix_salary_advances_employee_deducted", "employee_id", "is_deducted"),
        # FIFO settlement and aging scan (employee, oldest first) for the
        # advances a payslip may still recover.
        Index("ix_salary_advances_employee_date_deducted", "employee_id", "advance_date", "is_deducted"),
        # Payroll insights aging scans undecided advances across all staff.
        Index("ix_salary_advances_deducted_date", "is_deducted", "advance_date"),
        Index("ix_salary_advances_employee_date", "employee_id", "advance_date"),
    )

    id = Column(Integer, primary_key=True, index=True)

    employee_id = Column(Integer, ForeignKey("employees.id"), nullable=False)
    amount = Column(Numeric(10, 2), nullable=False)
    description = Column(Text, nullable=True)
    advance_date = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    
    # Tracking status. `is_deducted` means FULLY settled; a payslip that can
    # only recover part of an advance leaves `is_deducted` False and records
    # the recovered part in `settled_amount`, so the remainder stays pending
    # and is deducted (once) from a later payslip instead of being forgiven
    # or deducted twice. `settled_at` stamps the moment the advance closed.
    is_deducted = Column(Boolean, default=False, nullable=False)
    settled_amount = Column(Numeric(10, 2), nullable=False, default=0, server_default="0")
    settled_at = Column(DateTime(timezone=True), nullable=True)
    payroll_record_id = Column(Integer, ForeignKey("payroll_records.id"), nullable=True)
    
    # Metadata
    created_by_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now(), nullable=False)

    employee = relationship("Employee", backref="salary_advances")
    payroll_record = relationship("PayrollRecord", backref="deducted_advances")

    @property
    def remaining_amount(self) -> Decimal:
        """What a future payslip may still recover from this advance."""
        settled = Decimal(str(self.settled_amount or 0))
        total = Decimal(str(self.amount or 0))
        remaining = total - settled
        return remaining if remaining > 0 else Decimal("0.00")




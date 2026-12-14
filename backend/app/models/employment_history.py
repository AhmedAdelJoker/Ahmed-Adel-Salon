from sqlalchemy import (
    CheckConstraint,
    Column,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
)
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from app.db.base_class import Base


class EmploymentContract(Base):
    """One agreed employment contract period for an employee.

    `employees.contract_end_date` / `employment_type` stay the current-value
    columns every existing reader uses; this table is the history behind
    them — which terms were agreed, from when, and what replaced them. A new
    row is written when the type or end date changes (the previous row is
    marked `superseded`), and one initial row is backfilled per employee.
    """

    __tablename__ = "employment_contracts"
    __table_args__ = (
        CheckConstraint("end_date IS NULL OR end_date >= start_date", name="ck_contracts_dates_order"),
        Index("ix_contracts_employee_start", "employee_id", "start_date"),
        Index("ix_contracts_employee_status", "employee_id", "status"),
    )

    id = Column(Integer, primary_key=True, index=True)
    employee_id = Column(
        Integer, ForeignKey("employees.id", ondelete="CASCADE"), nullable=False, index=True
    )
    contract_type = Column(String(30), nullable=False, default="full_time")
    start_date = Column(Date, nullable=False)
    end_date = Column(Date, nullable=True)
    status = Column(String(20), nullable=False, default="active")  # active, superseded, ended
    document_id = Column(Integer, ForeignKey("employee_documents.id"), nullable=True, index=True)
    created_by_id = Column(Integer, ForeignKey("users.id"), nullable=True, index=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    employee = relationship("Employee", backref="contracts")


class EmployeeCompensation(Base):
    """One agreed pay package from `effective_from` until replaced.

    The current-value columns on `employees` (`base_salary` etc.) remain what
    payroll reads today; this table answers "what was this person paid in
    March?" without reverse-engineering old payroll snapshots. Rows are
    closed (`effective_to`) when a newer package takes over, never edited.
    """

    __tablename__ = "employee_compensations"
    __table_args__ = (
        CheckConstraint(
            "effective_to IS NULL OR effective_to >= effective_from",
            name="ck_compensations_dates_order",
        ),
        Index("ix_compensations_employee_from", "employee_id", "effective_from"),
    )

    id = Column(Integer, primary_key=True, index=True)
    employee_id = Column(
        Integer, ForeignKey("employees.id", ondelete="CASCADE"), nullable=False, index=True
    )
    effective_from = Column(Date, nullable=False)
    effective_to = Column(Date, nullable=True)
    base_salary = Column(Numeric(10, 2), nullable=False, default=0)
    commission_rate = Column(Numeric(5, 2), nullable=False, default=0)
    fixed_bonus = Column(Numeric(10, 2), nullable=False, default=0)
    approved_by_id = Column(Integer, ForeignKey("users.id"), nullable=True, index=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    employee = relationship("Employee", backref="compensations")

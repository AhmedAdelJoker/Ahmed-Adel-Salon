from sqlalchemy import (
    Column,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from app.db.base_class import Base


class EmployeeOnboardingStep(Base):
    """One onboarding checklist step for one employee.

    Templates live in `services.hr.onboarding_service` (by job category);
    rows are snapshots taken when the checklist is opened, so later template
    wording changes never rewrite a person's history. `status` is one of
    pending / done / skipped; completion stamps who closed it and when.
    """

    __tablename__ = "employee_onboarding_steps"
    __table_args__ = (
        UniqueConstraint("employee_id", "step_key", name="uq_onboarding_employee_step"),
        Index("ix_onboarding_employee_position", "employee_id", "position"),
    )

    id = Column(Integer, primary_key=True, index=True)
    employee_id = Column(
        Integer, ForeignKey("employees.id", ondelete="CASCADE"), nullable=False, index=True
    )
    step_key = Column(String(60), nullable=False)
    title_ar = Column(String(255), nullable=False)
    title_en = Column(String(255), nullable=False)
    position = Column(Integer, nullable=False, default=0)
    status = Column(String(20), nullable=False, default="pending")
    completed_at = Column(DateTime(timezone=True), nullable=True)
    completed_by_id = Column(Integer, ForeignKey("users.id"), nullable=True, index=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    employee = relationship("Employee", backref="onboarding_steps")

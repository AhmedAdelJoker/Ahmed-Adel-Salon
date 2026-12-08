from sqlalchemy import Column, Integer, String, Date, Text, ForeignKey, Enum as SQLEnum, CheckConstraint, Index
from sqlalchemy.orm import relationship
import enum

from app.core.clock import utc_now_naive
from app.db.base_class import Base


def _today_utc() -> object:
    """Date default: UTC today, matching the naive-UTC storage convention.

    Was ``datetime.utcnow``: a deprecated callable handing a *datetime* to a
    ``Date`` column, relying on the session timezone to truncate it.
    """
    return utc_now_naive().date()


class LeaveStatus(str, enum.Enum):
    pending = "pending"
    approved = "approved"
    rejected = "rejected"


class LeaveType(str, enum.Enum):
    vacation = "vacation"
    sick = "sick"
    other = "other"


class LeaveRequest(Base):
    __tablename__ = "leave_requests"
    __table_args__ = (
        CheckConstraint("end_date >= start_date", name="ck_leave_dates_order"),
        Index("ix_leaves_employee_start", "employee_id", "start_date"),
    )

    id = Column(Integer, primary_key=True, index=True)
    employee_id = Column(Integer, ForeignKey("employees.id", ondelete="CASCADE"), nullable=False, index=True)
    type = Column(String(20), nullable=False, default="vacation")
    start_date = Column(Date, nullable=False)
    end_date = Column(Date, nullable=False)
    reason = Column(Text, nullable=True)
    status = Column(String(20), nullable=False, default="pending")
    created_at = Column(Date, nullable=False, default=_today_utc)

    employee = relationship("Employee")

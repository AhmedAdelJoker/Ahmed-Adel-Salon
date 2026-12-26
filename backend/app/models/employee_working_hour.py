from datetime import datetime
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import Column, Integer, Time, Boolean, ForeignKey, Index
from sqlalchemy.orm import relationship

from app.db.base_class import Base


class EmployeeWorkingHour(Base):
    __tablename__ = "employee_working_hours"
    __table_args__ = (
        # One row per employee per weekday; the replace-all writer deletes
        # first, and the single-row writer upserts (see barber_availability).
        # A unique index rather than a constraint: SQLite cannot ADD a
        # constraint to a live table, and enforcement is identical.
        Index(
            "uq_employee_working_hours_employee_day",
            "employee_id",
            "day_of_week",
            unique=True,
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    employee_id = Column(Integer, ForeignKey("employees.id", ondelete="CASCADE"), nullable=False, index=True)
    day_of_week = Column(Integer, nullable=False)
    start_time = Column(Time, nullable=False)
    end_time = Column(Time, nullable=False)
    is_active = Column(Boolean, nullable=False, default=True)

    employee = relationship("Employee", back_populates="working_hours")




from datetime import datetime
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import Column, Index, Integer, Date, Text, ForeignKey
from sqlalchemy.orm import relationship

from app.db.base_class import Base


class EmployeeTimeOff(Base):
    __tablename__ = "employee_time_off"
    __table_args__ = (
        # Availability checks ask "is this employee off on this date?"
        # (migration d9f1d5e6b7c2).
        Index("ix_employee_time_off_date_employee", "off_date", "employee_id"),
        # One row per employee per day: a duplicate insert is a caller bug,
        # not a second day off (writers upsert / return the existing row).
        Index(
            "uq_employee_time_off_employee_date",
            "employee_id",
            "off_date",
            unique=True,
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    employee_id = Column(Integer, ForeignKey("employees.id", ondelete="CASCADE"), nullable=False, index=True)
    off_date = Column(Date, nullable=False)
    reason = Column(Text, nullable=True)

    employee = relationship("Employee", back_populates="time_offs")




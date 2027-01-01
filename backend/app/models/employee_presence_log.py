from datetime import datetime
from sqlalchemy import Column, Integer, String, DateTime, ForeignKey, Boolean, Numeric, Text, Date, Float, Index, JSON, text
from sqlalchemy.sql import func
from sqlalchemy.orm import relationship

from app.db.base_class import Base


class EmployeePresenceLog(Base):
    __tablename__ = "employee_presence_logs"
    __table_args__ = (
        # Every presence query filters employee + salon-day window; the
        # single-column employee index could not serve the created_at range.
        Index("ix_presence_employee_created", "employee_id", "created_at"),
        Index("ix_presence_created", "created_at"),
        Index("ix_presence_status", "status"),
    )

    id = Column(Integer, primary_key=True, index=True)
    employee_id = Column(Integer, ForeignKey("employees.id", ondelete="CASCADE"), nullable=False, index=True)
    status = Column(String(20), nullable=False)  # in, out, break, break_end
    is_late = Column(Boolean, default=False, nullable=False)
    late_minutes = Column(Integer, default=0, nullable=False)
    late_reason = Column(String(500), nullable=True)
    source = Column(String(30), default="manual")  # manual, biometric, import, auto
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    employee = relationship("Employee", back_populates="presence_logs")


class AttendancePenalty(Base):
    """Track penalties for late arrivals."""
    __tablename__ = "attendance_penalties"
    __table_args__ = (
        Index("ix_penalties_employee_date_source", "employee_id", "date", "source"),
        # One absence penalty per employee per day, enforced by the schema:
        # two concurrent absence runs used to double-charge the same day
        # because the existence check is a read followed by an insert.
        Index(
            "uq_penalties_absence_employee_day",
            "employee_id",
            "date",
            unique=True,
            sqlite_where=text("source = 'absence'"),
            postgresql_where=text("source = 'absence'"),
        ),
        Index("ix_penalties_date", "date"),
    )

    id = Column(Integer, primary_key=True, index=True)
    employee_id = Column(Integer, ForeignKey("employees.id", ondelete="CASCADE"), nullable=False, index=True)
    date = Column(Date, nullable=False)
    late_minutes = Column(Integer, default=0)
    reason = Column(String(500), nullable=True)
    penalty_amount = Column(Numeric(10, 2), default=0)
    is_excused = Column(Boolean, default=False)
    # "auto"  — created by the punch engine (late check-in policy)
    # "manual" — entered by an admin from the penalties tab
    source = Column(String(20), nullable=False, default="auto", server_default="auto")
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    employee = relationship("Employee", back_populates="attendance_penalties")


class AttendanceIdempotencyKey(Base):
    """Completed-response store for unattended punch writers (fingerprint).

    A device that retries a punch (flaky network) replays the stored
    response instead of recording a second punch. Only successful
    responses are stored; failures stay retryable. The 120-second
    duplicate window in the engine remains as a second line of defense
    for writers that send no key.
    """

    __tablename__ = "attendance_idempotency_keys"

    id = Column(Integer, primary_key=True, index=True)
    idempotency_key = Column(String(128), nullable=False, unique=True, index=True)
    endpoint = Column(String(50), nullable=False, default="fingerprint", server_default="fingerprint")
    employee_id = Column(Integer, ForeignKey("employees.id", ondelete="CASCADE"), nullable=False, index=True)
    status_type = Column(String(20), nullable=False)
    response_json = Column(JSON, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

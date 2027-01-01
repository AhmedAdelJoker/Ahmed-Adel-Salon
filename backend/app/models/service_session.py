from sqlalchemy import CheckConstraint, Column, Index, Integer, String, Numeric, Text, DateTime, ForeignKey
from sqlalchemy.sql import func
from sqlalchemy.orm import relationship

from app.db.base_class import Base


class ServiceSession(Base):
    __tablename__ = "service_sessions"
    __table_args__ = (
        # Created by migrations a8e1c4f29b3d (status, barber_id+status) and
        # c4d7e9f1a3b5 (appointment, customer) on migrated databases;
        # declared here for `create_all` parity.
        # Stored vocabulary is exactly active -> completed (the only two
        # writers in the codebase); reports.py used to filter on
        # completed_unpaid/checked_out which were never stored values.
        CheckConstraint(
            "status IN ('active', 'completed')",
            name="ck_service_sessions_status",
        ),
        Index("ix_service_sessions_appointment", "appointment_id"),
        Index("ix_service_sessions_customer", "customer_id"),
        Index("ix_service_sessions_status", "status"),
        Index("ix_service_sessions_barber_id_status", "barber_id", "status"),
    )

    id = Column(Integer, primary_key=True, index=True)
    appointment_id = Column(Integer, ForeignKey("appointments.id"), nullable=True)
    customer_id = Column(Integer, ForeignKey("customers.customer_id"), nullable=False)
    barber_id = Column(Integer, ForeignKey("employees.id"), nullable=False)
    status = Column(String(30), nullable=False, default="active")
    notes = Column(Text, nullable=True)
    total_price = Column(Numeric(10, 2), nullable=False, default=0)
    created_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=True,
    )

    appointment = relationship("Appointment", foreign_keys=[appointment_id])
    customer = relationship("Customer", back_populates="sessions")
    barber = relationship("Employee", back_populates="sessions")
    created_by_user = relationship("User")
    products = relationship("SessionProduct", back_populates="session", cascade="all, delete-orphan")

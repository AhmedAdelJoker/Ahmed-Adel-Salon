from datetime import datetime
from decimal import Decimal

from sqlalchemy import Column, Index, Integer, Numeric, DateTime, ForeignKey
from sqlalchemy.sql import func
from sqlalchemy.orm import relationship

from app.db.base_class import Base


class AppointmentTip(Base):
    """A tip the customer left for the barber who served them.

    Before this table the tip was appended to `appointments.notes` as free
    text — unqueryable, un-reportable, and it polluted the one field every
    board (queue, schedule, reception) renders. A tip is money: it gets a row,
    an owner and an index, exactly like a salary advance.

    One row per appointment (unique on `appointment_id`): the completion
    dialog writes once, and a double tap updates rather than duplicating.
    """

    __tablename__ = "appointment_tips"

    __table_args__ = (
        # One tip per appointment; a second write is an upsert, not a second tip.
        Index("uq_appointment_tips_appointment", "appointment_id", unique=True),
        # Barber earnings: tips for one employee in a date window.
        Index("ix_appointment_tips_employee_created", "employee_id", "created_at"),
    )

    id = Column(Integer, primary_key=True, index=True)

    appointment_id = Column(
        Integer, ForeignKey("appointments.id", ondelete="CASCADE"), nullable=False
    )
    # The barber the tip belongs to. Stored next to the appointment (which
    # already knows its barber) so the earnings query never has to join back.
    employee_id = Column(
        Integer, ForeignKey("employees.id", ondelete="CASCADE"), nullable=False
    )
    amount = Column(Numeric(10, 2), nullable=False, default=0, server_default="0")

    # Who recorded it (the barber, or a manager correcting the record).
    recorded_by_user_id = Column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    appointment = relationship("Appointment", backref="tip")
    employee = relationship("Employee", backref="appointment_tips")

    @property
    def amount_decimal(self) -> Decimal:
        return Decimal(str(self.amount or 0))
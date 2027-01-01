"""Append-only audit trail for appointment status transitions.

The reception board moves appointments between stages (waiting ->
in_progress -> completed -> ready_for_payment -> done, plus cancel/undo).
Before this table those moves only left `updated_at` behind: nobody could
answer "who moved this booking to the cashier, and when?", nor measure how
long a stage actually took. Every status change through the PATCH status
endpoint now writes one row here.
"""

from sqlalchemy import Column, Integer, String, Text, DateTime, ForeignKey, Index
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from app.db.base_class import Base


class AppointmentStatusHistory(Base):
    __tablename__ = "appointment_status_history"
    __table_args__ = (
        Index(
            "ix_appt_status_history_appt_created",
            "appointment_id",
            "created_at",
        ),
    )

    id = Column(Integer, primary_key=True, index=True)
    appointment_id = Column(
        Integer,
        ForeignKey("appointments.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    from_status = Column(String(30), nullable=True)
    to_status = Column(String(30), nullable=False, index=True)
    changed_by_user_id = Column(
        Integer, ForeignKey("users.id"), nullable=True, index=True
    )
    # Where the change originated: "reception_board", "barber_dashboard",
    # "api", ... Kept free-form so new surfaces need no migration.
    source = Column(String(50), nullable=True)
    reason = Column(Text, nullable=True)
    created_at = Column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )

    appointment = relationship("Appointment")
    changed_by_user = relationship("User", foreign_keys=[changed_by_user_id])

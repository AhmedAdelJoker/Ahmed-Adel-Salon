from sqlalchemy import Column, Integer, String, DateTime, ForeignKey, UniqueConstraint
from sqlalchemy.sql import func
from sqlalchemy.orm import relationship

from app.db.base_class import Base


class AlertAcknowledgement(Base):
    """Per-owner ack/snooze for a derived alert (stable `key` from the
    aggregate). `snoozed_until` NULL means acknowledged until the underlying
    condition clears; a timestamp re-surfaces the alert after it passes."""

    __tablename__ = "alert_acknowledgements"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    alert_key = Column(String(200), nullable=False, index=True)
    snoozed_until = Column(DateTime(timezone=True), nullable=True)
    acked_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    user = relationship("User")

    __table_args__ = (
        UniqueConstraint("user_id", "alert_key", name="uq_alert_ack_user_key"),
    )

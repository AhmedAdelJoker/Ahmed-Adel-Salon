from sqlalchemy import Column, Index, Integer, String, Text, DateTime, ForeignKey
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from app.db.base_class import Base


class ActivityLogArchive(Base):
    """Archived activity logs older than the retention period (24 months).

    This table mirrors the structure of `activity_logs` but is kept separate
    to keep the primary table lean for day-to-day queries. Records are moved
    here by the monthly archival job (`scripts/archive_activity_logs.py`).
    """
    __tablename__ = "activity_logs_archive"

    __table_args__ = (
        Index("ix_activity_logs_archive_user_created", "user_id", "created_at"),
        Index("ix_activity_logs_archive_created_action", "created_at", "action"),
        Index("ix_activity_logs_archive_action_created", "action", "created_at"),
        Index("ix_activity_logs_archive_entity_created", "entity_type", "created_at"),
        Index("ix_activity_logs_archive_entity_id_created", "entity_type", "entity_id", "created_at"),
        Index("ix_activity_logs_archive_created", "created_at"),
    )

    id = Column(Integer, primary_key=True, index=True)

    user_id = Column(Integer, ForeignKey("users.id"), nullable=True)

    action = Column(String(100), nullable=False)
    entity_type = Column(String(100), nullable=False)
    entity_id = Column(Integer, nullable=True)

    description = Column(Text, nullable=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    user = relationship("User")
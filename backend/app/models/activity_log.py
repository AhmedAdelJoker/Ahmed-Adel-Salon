from sqlalchemy import Column, Index, Integer, String, Text, DateTime, ForeignKey
from sqlalchemy.sql import func
from sqlalchemy.orm import relationship

from app.db.base_class import Base


class ActivityLog(Base):
    __tablename__ = "activity_logs"

    # The list page filters by actor/action/entity and always orders newest
    # first. These composites must live in the model, not only in migrations:
    # a database built by `create_all` (the runtime bootstrap path) otherwise
    # gets none of them and every filter becomes a full scan as the log grows.
    __table_args__ = (
        Index("ix_activity_logs_user_created", "user_id", "created_at"),
        Index("ix_activity_logs_created_action", "created_at", "action"),
        Index("ix_activity_logs_action_created", "action", "created_at"),
        Index("ix_activity_logs_entity_created", "entity_type", "created_at"),
        Index("ix_activity_logs_entity_id_created", "entity_type", "entity_id", "created_at"),
        Index("ix_activity_logs_created", "created_at"),
    )

    id = Column(Integer, primary_key=True, index=True)

    user_id = Column(Integer, ForeignKey("users.id"), nullable=True)

    action = Column(String(100), nullable=False)
    entity_type = Column(String(100), nullable=False)
    entity_id = Column(Integer, nullable=True)

    description = Column(Text, nullable=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    user = relationship("User")
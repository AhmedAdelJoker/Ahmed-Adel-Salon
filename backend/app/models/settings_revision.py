from sqlalchemy import Column, Index, Integer, DateTime, ForeignKey, JSON
from sqlalchemy.sql import func

from app.db.base_class import Base


class SettingsRevision(Base):
    """Append-only history of business-settings writes.

    Each row captures the resulting `version` and a field-level diff
    ({field: {"old": ..., "new": ...}}) so any prior state can be restored
    precisely — the activity log alone only carries a human-readable
    Arabic sentence, which cannot be replayed.
    """

    __tablename__ = "settings_revisions"
    # Timeline reads filter by actor and by settings row, newest first.
    __table_args__ = (
        Index("ix_settings_revisions_actor_created", "actor_user_id", "created_at"),
        Index("ix_settings_revisions_bs_created", "business_settings_id", "created_at"),
    )

    id = Column(Integer, primary_key=True, index=True)
    business_settings_id = Column(Integer, nullable=False, default=1, index=True)
    version = Column(Integer, nullable=False, index=True)
    actor_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    diff = Column(JSON, nullable=False, default=dict)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

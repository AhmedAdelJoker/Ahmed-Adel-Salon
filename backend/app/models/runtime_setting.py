from sqlalchemy import Column, Integer, String, DateTime, ForeignKey, JSON
from sqlalchemy.sql import func

from app.db.base_class import Base


class RuntimeSetting(Base):
    """One row per settings namespace (security policies today).

    Replaces the legacy `runtime_data/runtime_settings.json` file: a file is
    per-replica and invisible to backups/audits, while this row is versioned,
    attributable (`updated_by_user_id`) and lives with the rest of the data.
    """

    __tablename__ = "runtime_settings"

    namespace = Column(String(100), primary_key=True)
    value = Column(JSON, nullable=False, default=dict)
    version = Column(Integer, nullable=False, default=1)
    updated_at = Column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
    updated_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)

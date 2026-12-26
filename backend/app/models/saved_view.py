from sqlalchemy import Column, DateTime, ForeignKey, Integer, JSON, String, UniqueConstraint
from sqlalchemy.sql import func

from app.db.base_class import Base


class SavedView(Base):
    """A named, per-user snapshot of a screen's filter state.

    Kinds are screen-scoped (``reports`` today). The payload is opaque
    JSON owned by the frontend; the backend only guarantees ownership,
    naming, and one view per (user, kind, name).
    """

    __tablename__ = "saved_views"
    __table_args__ = (
        UniqueConstraint("user_id", "kind", "name", name="uq_saved_views_user_kind_name"),
    )

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    kind = Column(String(30), nullable=False, default="reports", index=True)
    name = Column(String(120), nullable=False)
    payload = Column(JSON, nullable=False, default=dict)

    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

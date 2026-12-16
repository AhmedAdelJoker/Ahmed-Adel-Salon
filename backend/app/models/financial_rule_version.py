from sqlalchemy import Column, DateTime, ForeignKey, Integer, JSON, Text
from sqlalchemy.sql import func
from sqlalchemy.orm import relationship

from app.db.base_class import Base


class FinancialRuleVersion(Base):
    """Immutable history of financial-rules saves.

    The activity log truncates old/new values into a 1000-char description;
    this table keeps the structured before/after documents (plus who saved,
    why, and the resulting settings version) so a rule change can be audited
    and diffed long after the fact. Rows are append-only: a save inserts,
    never updates.
    """

    __tablename__ = "financial_rule_versions"

    id = Column(Integer, primary_key=True, index=True)
    version = Column(Integer, nullable=False, index=True)
    changed_by_id = Column(Integer, ForeignKey("users.id"), nullable=True, index=True)
    reason = Column(Text, nullable=True)
    old_values = Column(JSON, nullable=True)
    new_values = Column(JSON, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False, index=True)

    changed_by = relationship("User", foreign_keys=[changed_by_id])

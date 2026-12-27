"""Append-only log of approval decisions across every queue.

One table for five queues: ``kind`` names the queue and ``source_id`` is the
row id inside that queue's own table. There is deliberately no foreign key
-- the source belongs to a different table per kind -- so the pair is the
identity, indexed together with ``created_at`` for the timeline read.

``from_status``/``to_status`` keep the decision's move readable even after
the source row changes again; ``note`` is the reviewer's own note.

The table is append-only: a decision is evidence, and evidence that can be
rewritten proves nothing. The ORM guard below rejects UPDATE/DELETE in the
application; the database-level trigger and grants are tracked for a
migration (see AUDIT_V3.1/AGENT_REPORTS/approvals-low-medium.md).
"""

from sqlalchemy import (
    Column,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    event as sa_event,
)
from sqlalchemy.orm import Mapper, relationship
from sqlalchemy.sql import func

from app.db.base_class import Base


class AppendOnlyViolation(RuntimeError):
    """An ``approval_events`` row was about to be updated or deleted."""


class ApprovalEvent(Base):
    __tablename__ = "approval_events"
    __table_args__ = (
        Index("ix_approval_events_kind_source_created", "kind", "source_id", "created_at"),
        Index("ix_approval_events_actor_created", "actor_id", "created_at"),
    )

    id = Column(Integer, primary_key=True, index=True)
    kind = Column(String(30), nullable=False)
    source_id = Column(Integer, nullable=False)
    action = Column(String(30), nullable=False)
    from_status = Column(String(30), nullable=True)
    to_status = Column(String(30), nullable=False)
    actor_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    note = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    actor = relationship("User", foreign_keys=[actor_id])


@sa_event.listens_for(ApprovalEvent, "before_update")
@sa_event.listens_for(ApprovalEvent, "before_delete")
def _forbid_approval_event_mutation(
    mapper: Mapper, connection: object, target: ApprovalEvent
) -> None:
    raise AppendOnlyViolation(
        "approval_events is append-only: UPDATE and DELETE are not allowed"
    )

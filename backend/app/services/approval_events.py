"""Record an approval decision once, whichever queue and entry point made it.

The caller owns the transaction: the event joins the same session as the
decision it describes and commits with it, like ``audit_log_atomic``. A
decision that rolls back leaves no event, and an event never commits on its
own.

Known ``action`` values: ``approve``, ``reject``, ``audit``, ``cancel``,
``manager_approve``, ``manager_reject``, ``owner_approve``, ``owner_reject``.

One decision, one event: a double submit (or a retry of a transaction whose
first attempt actually committed) used to append a second event for the same
move, and ``approval_events`` has no unique constraint to stop it. The
recorder now reuses an identical event -- same queue, source row, action and
status move -- instead of adding another. The check is best-effort under
concurrency (two transactions that both see no event can both insert, since
there is no unique index); the decision endpoints themselves serialize the
move by claiming the source row's status, and payroll locks the row.

Append-only: the ``ApprovalEvent`` model rejects UPDATE and DELETE at the ORM
level (``AppendOnlyViolation``); this service only ever inserts. Database-level
enforcement (trigger + grants) needs a migration and is tracked as
``deferred-migration`` in AUDIT_V3.1/AGENT_REPORTS/approvals-low-medium.md.
"""

from sqlalchemy.orm import Session

from app.models.approval_event import ApprovalEvent

KIND_ADJUSTMENTS = "adjustments"
KIND_EXPENSES = "expenses"
KIND_PAYROLL = "payroll"
KIND_EXPENSE_EDITS = "expenseEdits"
KIND_DISCOUNTS = "discounts"

KINDS = (
    KIND_ADJUSTMENTS,
    KIND_EXPENSES,
    KIND_PAYROLL,
    KIND_EXPENSE_EDITS,
    KIND_DISCOUNTS,
)


def _is_same_decision(
    event: ApprovalEvent,
    *,
    kind: str,
    source_id: int,
    action: str,
    from_status: str | None,
    to_status: str,
) -> bool:
    return (
        event.kind == kind
        and event.source_id == source_id
        and event.action == action
        and event.from_status == from_status
        and event.to_status == to_status
    )


def record_approval_event(
    db: Session,
    *,
    kind: str,
    source_id: int,
    action: str,
    to_status: str,
    from_status: str | None = None,
    actor_id: int | None = None,
    note: str | None = None,
) -> ApprovalEvent:
    if kind not in KINDS:
        raise ValueError(f"Unknown approval kind: {kind}")

    # Pending objects first: the session runs with autoflush=False, so an
    # event added earlier in this same transaction is invisible to the query.
    for pending in db.new:
        if isinstance(pending, ApprovalEvent) and _is_same_decision(
            pending,
            kind=kind,
            source_id=source_id,
            action=action,
            from_status=from_status,
            to_status=to_status,
        ):
            return pending

    from_filter = (
        ApprovalEvent.from_status.is_(None)
        if from_status is None
        else ApprovalEvent.from_status == from_status
    )
    existing = (
        db.query(ApprovalEvent)
        .filter(
            ApprovalEvent.kind == kind,
            ApprovalEvent.source_id == source_id,
            ApprovalEvent.action == action,
            ApprovalEvent.to_status == to_status,
            from_filter,
        )
        .order_by(ApprovalEvent.id.desc())
        .first()
    )
    if existing is not None:
        return existing

    event = ApprovalEvent(
        kind=kind,
        source_id=source_id,
        action=action,
        from_status=from_status,
        to_status=to_status,
        actor_id=actor_id,
        note=note,
    )
    db.add(event)
    return event

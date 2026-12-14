"""Record an approval decision once, whichever queue and entry point made it.

The caller owns the transaction: the event joins the same session as the
decision it describes and commits with it, like ``audit_log_atomic``. A
decision that rolls back leaves no event, and an event never commits on its
own.

Known ``action`` values: ``approve``, ``reject``, ``audit``, ``cancel``,
``manager_approve``, ``manager_reject``, ``owner_approve``, ``owner_reject``.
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

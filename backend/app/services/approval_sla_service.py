"""Escalation for stale approval requests.

The approvals inbox already creates a notification the moment a request
lands — but nothing brings it back if nobody acts. A request can sit for
a week while every daily view quietly stops surfacing it (the queues page
by pending status, and the oldest items scroll away).

This sweep runs daily (see `scheduled_approval_sla_escalation` in main):
anything pending longer than `STALE_HOURS` produces ONE digest
notification per reviewer who can actually act on it — manager-stage
items to managers/admins/owners, owner-stage items to owners/admins
only. The 20-hour dedupe window means a manual re-run (or a restart that
shifts the interval) cannot spam the same digest twice in a day.
"""

from __future__ import annotations

from datetime import timedelta

from sqlalchemy.orm import Session

from app.core.clock import utc_now_naive
from app.models.discount_approval_request import DiscountApprovalRequest
from app.models.expense import Expense
from app.models.expense_edit_request import ExpenseEditRequest
from app.models.invoice_adjustment_request import InvoiceAdjustmentRequest
from app.models.notification import Notification
from app.models.payroll_record import PayrollRecord
from app.models.user import User

SLA_TITLE = "تنبيه موافقات متأخرة"
STALE_HOURS = 48
DEDUPE_HOURS = 20

_MANAGEMENT_ROLES = ("owner", "admin", "manager")
_OWNER_ROLES = ("owner", "admin")


def _stale(db: Session, model, statuses: tuple[str, ...], cutoff):
    return (
        db.query(model)
        .filter(model.status.in_(statuses), model.created_at < cutoff)
        .order_by(model.id.asc())
        .all()
    )


def escalate_stale_approvals(db: Session, *, stale_hours: int = STALE_HOURS) -> dict:
    """Notify reviewers about approval requests older than `stale_hours`.

    Returns counts: how many items are stale per queue, and how many
    digest notifications were actually written (dedupe may suppress some).
    """
    cutoff = utc_now_naive() - timedelta(hours=stale_hours)

    adjustments = _stale(db, InvoiceAdjustmentRequest, ("pending",), cutoff)
    expenses = _stale(db, Expense, ("pending_audit",), cutoff)
    edits_manager_stage = _stale(
        db, ExpenseEditRequest, ("pending", "pending_manager"), cutoff
    )
    edits_owner_stage = _stale(db, ExpenseEditRequest, ("pending_owner",), cutoff)
    # The other two queues the approvals center shows had no escalation at
    # all: a discount request or a payroll draft could wait forever.
    discounts = _stale(db, DiscountApprovalRequest, ("pending", "processing"), cutoff)
    payroll = _stale(db, PayrollRecord, ("draft",), cutoff)

    stale_total = (
        len(adjustments)
        + len(expenses)
        + len(edits_manager_stage)
        + len(edits_owner_stage)
        + len(discounts)
        + len(payroll)
    )
    if stale_total == 0:
        return {
            "stale": 0,
            "adjustments": 0,
            "expenses": 0,
            "expense_edits": 0,
            "discounts": 0,
            "payroll": 0,
            "notified": 0,
        }

    def digest_lines(*, include_owner_stage: bool) -> list[str]:
        lines: list[str] = []
        if adjustments:
            ids = "، ".join(f"#{row.id}" for row in adjustments[:5])
            lines.append(f"تعديلات فواتير بانتظار القرار: {len(adjustments)} ({ids})")
        if expenses:
            ids = "، ".join(f"#{row.id}" for row in expenses[:5])
            lines.append(f"مصروفات بانتظار التدقيق: {len(expenses)} ({ids})")
        if edits_manager_stage:
            ids = "، ".join(f"#{row.id}" for row in edits_manager_stage[:5])
            lines.append(f"تعديلات مصروفات بانتظار مراجعة المدير: {len(edits_manager_stage)} ({ids})")
        if include_owner_stage and edits_owner_stage:
            ids = "، ".join(f"#{row.id}" for row in edits_owner_stage[:5])
            lines.append(f"تعديلات مصروفات بانتظار اعتماد المالك: {len(edits_owner_stage)} ({ids})")
        if discounts:
            ids = "، ".join(f"#{row.id}" for row in discounts[:5])
            lines.append(f"اعتمادات خصم بانتظار القرار: {len(discounts)} ({ids})")
        if payroll:
            ids = "، ".join(f"#{row.id}" for row in payroll[:5])
            lines.append(f"كشوف رواتب بانتظار التدقيق: {len(payroll)} ({ids})")
        return lines

    recipients = (
        db.query(User)
        .filter(User.role.in_(_MANAGEMENT_ROLES), User.is_active.is_(True))
        .all()
    )
    dedupe_since = utc_now_naive() - timedelta(hours=DEDUPE_HOURS)
    notified = 0

    for recipient in recipients:
        role = (recipient.role or "").lower()
        lines = digest_lines(include_owner_stage=role in _OWNER_ROLES)
        if not lines:
            continue
        already = (
            db.query(Notification.id)
            .filter(
                Notification.user_id == recipient.id,
                Notification.title == SLA_TITLE,
                Notification.created_at >= dedupe_since,
            )
            .first()
        )
        if already:
            continue
        db.add(
            Notification(
                user_id=recipient.id,
                user_role=recipient.role,
                title=SLA_TITLE,
                message="\n".join(lines),
            )
        )
        notified += 1

    if notified:
        db.commit()

    return {
        "stale": stale_total,
        "adjustments": len(adjustments),
        "expenses": len(expenses),
        "expense_edits": len(edits_manager_stage) + len(edits_owner_stage),
        "discounts": len(discounts),
        "payroll": len(payroll),
        "notified": notified,
    }

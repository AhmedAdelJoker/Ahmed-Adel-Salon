"""Daily reminders for contracts and documents reaching expiry.

`contract_end_date` and `employee_documents.expiry_date` have been stored
all along, and both already have "what expires soon" queries behind the HR
page — but surfacing them only when someone opens that page is how a
renewal gets discovered at payroll time. This sweep (daily, see
`scheduled_expiry_reminders` in main) pushes one digest per manager-class
reviewer when anything falls inside the 30-day window, deduped within 20h
exactly like the approval SLA escalation.
"""

from __future__ import annotations

from datetime import timedelta

from sqlalchemy.orm import Session

from app.core.clock import salon_now, utc_now_naive
from app.models.employee import Employee
from app.models.employee_document import EmployeeDocument
from app.models.notification import Notification
from app.models.user import User

REMINDER_TITLE = "تنبيه استحقاقات قادمة"
WINDOW_DAYS = 30
DEDUPE_HOURS = 20
_RECIPIENT_ROLES = ("owner", "admin", "manager")


def send_expiry_reminders(db: Session, *, window_days: int = WINDOW_DAYS) -> dict:
    """Notify management about contracts/documents expiring within the window."""
    today = salon_now().date()
    horizon_date = today + timedelta(days=window_days)
    now_utc = utc_now_naive()
    horizon_utc = now_utc + timedelta(days=window_days)

    # Suspended employees still have contracts that expire (and payroll
    # consequences when they lapse) — only leavers drop out of both lists.
    contracts = (
        db.query(Employee)
        .filter(
            Employee.contract_end_date.isnot(None),
            Employee.contract_end_date >= today,
            Employee.contract_end_date <= horizon_date,
            Employee.status != "resigned",
        )
        .order_by(Employee.contract_end_date.asc())
        .all()
    )
    documents = (
        db.query(EmployeeDocument)
        .join(Employee, EmployeeDocument.employee_id == Employee.id)
        .filter(
            EmployeeDocument.expiry_date.isnot(None),
            EmployeeDocument.expiry_date >= now_utc,
            EmployeeDocument.expiry_date <= horizon_utc,
            Employee.status != "resigned",
        )
        .order_by(EmployeeDocument.expiry_date.asc())
        .all()
    )

    if not contracts and not documents:
        return {"contracts": 0, "documents": 0, "notified": 0}

    lines: list[str] = []
    if contracts:
        names = "، ".join(employee.full_name for employee in contracts[:5])
        lines.append(f"عقود تنتهي خلال {window_days} يومًا: {len(contracts)} ({names})")
    if documents:
        titles = "، ".join(
            f"{doc.title} ({doc.employee.full_name if doc.employee else '—'})"
            for doc in documents[:5]
        )
        lines.append(f"مستندات تنتهي خلال {window_days} يومًا: {len(documents)} ({titles})")

    recipients = (
        db.query(User)
        .filter(User.role.in_(_RECIPIENT_ROLES), User.is_active.is_(True))
        .all()
    )
    dedupe_since = utc_now_naive() - timedelta(hours=DEDUPE_HOURS)
    notified = 0
    for recipient in recipients:
        already = (
            db.query(Notification.id)
            .filter(
                Notification.user_id == recipient.id,
                Notification.title == REMINDER_TITLE,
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
                title=REMINDER_TITLE,
                message="\n".join(lines),
            )
        )
        notified += 1

    if notified:
        db.commit()

    return {
        "contracts": len(contracts),
        "documents": len(documents),
        "notified": notified,
    }

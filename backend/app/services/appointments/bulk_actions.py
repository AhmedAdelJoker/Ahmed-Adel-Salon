"""Bulk appointment actions.

The board's multi-select reuses the same rules as the single-status PATCH
instead of a second, looser write path: canonical statuses, the transition
table, the permission matrix, the barber-slot re-check on reactivation, the
status history and the cancellation log. Per-row failures are collected as
`skipped` reasons, and the whole selection is one transaction.
"""
from fastapi import HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.booking_status import (
    bump_appointment_version,
    transition_permission_denied,
)
from app.core.errors import http_error
from app.core.roles import is_role_allowed
from app.models.appointment import Appointment
from app.models.customer import Customer
from app.models.customer_cancellation_log import CustomerCancellationLog
from app.models.user import User
from app.schemas.appointment import (
    AppointmentBulkActionRequest,
    AppointmentBulkActionResponse,
    BulkActionSkip,
)
from app.services.appointment_status_history import record_status_change
from app.services.appointments.events import publish_appointment_event
from app.services.appointments.serialization import (
    appointment_duration_minutes,
    appointment_eager_options,
)
from app.services.appointments.slot_rules import ensure_available_slot
from app.services.appointments.status import (
    RELEASED_STATUSES,
    allowed_status_transitions,
    apply_cancellation_count,
    canonical_status,
)


def run_bulk_action(
    db: Session,
    payload: AppointmentBulkActionRequest,
    current_user: User,
) -> AppointmentBulkActionResponse:
    # The router's shared staff gate admits accountants (read/audit only);
    # a bulk activate/cancel is a write, so refuse it here as well.
    if not is_role_allowed(
        getattr(current_user, "role", None),
        "cashier",
        "barber",
        "manager",
        "admin",
        "owner",
    ):
        raise http_error(
            403,
            "FORBIDDEN",
            "ليس لديك صلاحية لتنفيذ إجراء جماعي على الحجوزات",
        )
    target = canonical_status("waiting" if payload.action == "activate" else "cancelled")
    rows = (
        db.query(Appointment)
        .options(*appointment_eager_options())
        .filter(Appointment.id.in_(payload.ids))
        .all()
    )
    by_id = {row.id: row for row in rows}
    updated: list[int] = []
    skipped: list[BulkActionSkip] = []
    own_barber_id = getattr(current_user, "barber_id", None) or getattr(
        current_user, "employee_id", None
    )

    def skip(appointment_id: int, code: str, message: str) -> None:
        skipped.append(BulkActionSkip(id=appointment_id, code=code, message=message))

    for appointment_id in payload.ids:
        appointment = by_id.get(appointment_id)
        if appointment is None:
            skip(appointment_id, "NOT_FOUND", "الحجز غير موجود")
            continue
        if current_user.role == "barber" and own_barber_id != appointment.barber_id:
            skip(appointment_id, "FORBIDDEN", "ليس لديك صلاحية لهذا الحجز")
            continue

        old_status = appointment.status
        old_canonical = canonical_status(old_status)
        if old_canonical == target:
            skip(appointment_id, "NO_CHANGE", "الحجز بالفعل في هذه الحالة")
            continue

        allowed = allowed_status_transitions(old_status)
        if allowed is not None and target not in allowed:
            skip(
                appointment_id,
                "INVALID_TRANSITION",
                f"لا يمكن الانتقال من '{old_status}' إلى '{target}'",
            )
            continue
        if transition_permission_denied(
            getattr(current_user, "role", None), old_canonical, target
        ):
            skip(appointment_id, "FORBIDDEN", "ليس لديك صلاحية لتنفيذ هذا الانتقال")
            continue

        # Reactivating a released booking puts it back on a chair: the same
        # working-hours/overlap check as the single-status endpoint.
        if (
            payload.action == "activate"
            and old_canonical in RELEASED_STATUSES
            and appointment.barber_id
        ):
            try:
                ensure_available_slot(
                    db,
                    barber_id=appointment.barber_id,
                    appointment_date=appointment.appointment_date,
                    appointment_time=appointment.appointment_time,
                    duration_minutes=appointment_duration_minutes(appointment),
                    exclude_appointment_id=appointment.id,
                )
            except HTTPException as exc:
                detail = exc.detail
                message = (
                    detail.get("message")
                    if isinstance(detail, dict)
                    else str(detail)
                )
                skip(appointment_id, "SLOT_CONFLICT", message or "تعارض في الموعد")
                continue

        if payload.action == "cancel":
            reason = (payload.reason or "").strip()
            if reason:
                appointment.cancellation_reason = reason
            customer = (
                db.query(Customer)
                .filter(Customer.customer_id == appointment.customer_id)
                .first()
            )
            if customer:
                # Same symmetric counter as the single-status path: moving
                # inside the released family (auto-cancelled -> cancelled)
                # must not add a second penalty.
                apply_cancellation_count(customer, old_status, target)
                db.add(
                    CustomerCancellationLog(
                        customer_id=customer.customer_id,
                        appointment_id=appointment.id,
                        reason=reason or appointment.cancellation_reason,
                        cancelled_by_user_id=getattr(current_user, "id", None),
                    )
                )

        appointment.status = target
        appointment.updated_by_user_id = getattr(current_user, "id", None)
        bump_appointment_version(appointment)
        record_status_change(
            db,
            appointment,
            from_status=old_status,
            to_status=target,
            changed_by_user_id=getattr(current_user, "id", None),
            source="bulk_action",
            reason=payload.reason if payload.action == "cancel" else None,
        )
        updated.append(appointment.id)

    if updated:
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            raise http_error(
                409,
                "BULK_ACTION_CONFLICT",
                "تعارض في أحد المواعيد المحددة؛ لم يُحفظ أي تعديل. أعد المحاولة.",
            )
        for appointment_id in updated:
            publish_appointment_event(
                "appointment_updated", appointment_id, status=target
            )

    return AppointmentBulkActionResponse(updated=updated, skipped=skipped)

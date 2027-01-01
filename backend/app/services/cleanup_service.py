from datetime import timedelta

from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.core.clock import utc_now_naive
from app.models.appointment import Appointment
from app.models.appointment_service import AppointmentService
from app.models.appointment_status_history import AppointmentStatusHistory
from app.models.invoice import Invoice
from app.models.service_session import ServiceSession
from app.models.waitlist_entry import WaitlistEntry


def cleanup_old_cancelled_appointments(db: Session, *, older_than_days: int = 30) -> dict:
    """Purge cancelled appointments older than ``older_than_days``.

    Hard delete is irreversible, so an appointment that carries money or an
    operation is kept even when it is old:

    * an invoice was issued on it,
    * a service session exists for it,
    * a waitlist entry was converted into it.

    The appointment's own service lines and status history are removed with
    it in the same transaction. The history FK is ``ON DELETE CASCADE``, but a
    bulk delete bypasses ORM cascades and SQLite does not enforce FKs by
    default, so the children are deleted explicitly to behave the same on
    both engines.

    The caller owns the transaction (no commit here): the endpoint writes its
    audit row and commits both together.

    Returns ``{"deleted": n, "skipped": m}``.
    """
    cutoff = utc_now_naive() - timedelta(days=older_than_days)
    ids = [
        row.id
        for row in db.query(Appointment.id)
        .filter(
            Appointment.status == "cancelled",
            Appointment.updated_at <= cutoff,
        )
        .all()
    ]
    if not ids:
        return {"deleted": 0, "skipped": 0}

    protected: set[int] = set()
    for column in (
        Invoice.appointment_id,
        ServiceSession.appointment_id,
        WaitlistEntry.converted_to_appointment_id,
    ):
        protected |= {
            row[0] for row in db.query(column).filter(column.in_(ids)).all() if row[0] is not None
        }

    deletable = [appointment_id for appointment_id in ids if appointment_id not in protected]
    if not deletable:
        return {"deleted": 0, "skipped": len(ids)}

    db.query(AppointmentStatusHistory).filter(
        AppointmentStatusHistory.appointment_id.in_(deletable)
    ).delete(synchronize_session=False)
    db.query(AppointmentService).filter(
        AppointmentService.appointment_id.in_(deletable)
    ).delete(synchronize_session=False)
    result = db.execute(delete(Appointment).where(Appointment.id.in_(deletable)))

    return {"deleted": result.rowcount, "skipped": len(ids) - len(deletable)}

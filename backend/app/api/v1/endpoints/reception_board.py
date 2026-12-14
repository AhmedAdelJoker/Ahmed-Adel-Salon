"""Reception board aggregate: one payload for the whole day board.

Before this endpoint the reception screen fetched a flat list of the day's
appointments (capped at the list endpoint's limit) and rebuilt the columns,
counts and queue on the client. This returns the server-grouped columns,
the counts, and today's active walk-in queue in a single request; the
reception page flattens `columns` back into the appointment list its hook
already filters/searches.
"""

from datetime import date
from decimal import Decimal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session, joinedload, selectinload

from app.api.deps import require_any_staff
from app.services.appointments.serialization import appointment_to_read
from app.core.booking_enums import AppointmentStatus
from app.core.clock import salon_day_bounds_utc, salon_now
from app.db.session import get_db
from app.models.appointment import Appointment
from app.models.user import User
from app.models.walk_in_queue import WalkInQueue
from app.schemas.reception import ReceptionBoardRead

router = APIRouter(prefix="/reception", tags=["Reception"])

# Column -> canonical statuses, mirroring the frontend board's COLUMNS.
# Values come from AppointmentStatus so this mapping cannot drift from the
# single source of truth in booking_enums.
_COLUMNS: dict[str, set[str]] = {
    "waiting": {
        AppointmentStatus.PENDING.value,
        AppointmentStatus.CONFIRMED.value,
        AppointmentStatus.WAITING.value,
    },
    "in_service": {AppointmentStatus.IN_PROGRESS.value},
    "review": {AppointmentStatus.COMPLETED.value},
    "cashier": {AppointmentStatus.READY_FOR_PAYMENT.value},
    "done": {AppointmentStatus.DONE.value},
}
_RELEASED = {
    AppointmentStatus.CANCELLED.value,
    AppointmentStatus.AUTO_CANCELLED.value,
    "no_show",
}


def _canonical_status(raw: str | None) -> str:
    """Normalise a stored status via the canonical enum.

    Falls back to the lower-cased raw value for any legacy string the enum
    does not know, so an unexpected value lands in `other`/cancelled counts
    instead of failing the whole board request.
    """
    value = (raw or "").strip().lower()
    try:
        return AppointmentStatus.from_raw(value).value
    except ValueError:
        return value


def _board_eager_options() -> tuple:
    """Lighter eager-load than the list endpoint's.

    The board never reads `invoices`, so loading them here would cost an
    extra batched query per request for data nobody renders.
    """
    return (
        joinedload(Appointment.services),
        selectinload(Appointment.customer),
        selectinload(Appointment.barber),
    )


def _serialize_queue_entry(entry: WalkInQueue) -> dict:
    customer = entry.customer
    service = entry.service
    requested = entry.requested_employee
    assigned = entry.assigned_employee
    return {
        "id": entry.id,
        "ticket_no": entry.ticket_no,
        "status": entry.status,
        "customer_id": entry.customer_id,
        "customer_name": (
            f"{customer.first_name or ''} {customer.last_name or ''}".strip()
            if customer
            else None
        ),
        "customer_phone": customer.phone if customer else None,
        "service_id": entry.service_id,
        "service_name": service.name if service else None,
        "requested_employee_id": entry.requested_employee_id,
        "requested_employee_name": (
            (requested.display_name or requested.full_name) if requested else None
        ),
        "assigned_employee_id": entry.assigned_employee_id,
        "assigned_employee_name": (
            (assigned.display_name or assigned.full_name) if assigned else None
        ),
        "arrived_at": entry.arrived_at,
        "estimated_wait_minutes": entry.estimated_wait_minutes,
    }


@router.get("/board", response_model=ReceptionBoardRead)
def reception_board(
    board_date: date | None = Query(None, alias="date"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    """Day board payload: grouped columns + counts + active walk-in queue."""
    target = board_date or salon_now().date()

    # Barbers only ever see their own chair (same scoping as the flat list).
    barber_scope: int | None = None
    if current_user.role == "barber":
        barber_scope = getattr(current_user, "barber_id", None) or getattr(
            current_user, "employee_id", None
        )
        if not barber_scope:
            return {
                "date": target.isoformat(),
                "columns": {key: [] for key in _COLUMNS},
                "counts": {
                    "total": 0,
                    "waiting": 0,
                    "in_service": 0,
                    "review": 0,
                    "cashier": 0,
                    "done": 0,
                    "cancelled": 0,
                    "other": 0,
                    "done_estimated_total": 0.0,
                },
                "appointments": [],
                "queue": [],
            }

    query = (
        db.query(Appointment)
        .options(*_board_eager_options())
        .filter(Appointment.appointment_date == target)
        .order_by(Appointment.appointment_time.asc(), Appointment.id.asc())
    )
    if barber_scope is not None:
        query = query.filter(Appointment.barber_id == barber_scope)
    rows = query.all()

    columns: dict[str, list] = {key: [] for key in _COLUMNS}
    cancelled = 0
    other = 0
    done_estimated_total = Decimal("0")
    for row in rows:
        status = _canonical_status(row.status)
        if status in _RELEASED:
            cancelled += 1
            continue
        read = appointment_to_read(db, row)
        placed = False
        for key, statuses in _COLUMNS.items():
            if status in statuses:
                columns[key].append(read)
                placed = True
                break
        if not placed:
            other += 1
        if status == "done":
            done_estimated_total += Decimal(str(row.total_estimated_price or 0))

    queue: list[dict] = []
    if barber_scope is None:
        day_start, day_end = salon_day_bounds_utc(target)
        queue_rows = (
            db.query(WalkInQueue)
            .options(
                selectinload(WalkInQueue.customer),
                selectinload(WalkInQueue.service),
                selectinload(WalkInQueue.requested_employee),
                selectinload(WalkInQueue.assigned_employee),
            )
            .filter(
                WalkInQueue.arrived_at >= day_start,
                WalkInQueue.arrived_at < day_end,
                WalkInQueue.status.in_(["waiting", "called", "in_service"]),
            )
            .order_by(WalkInQueue.arrived_at.asc())
            .all()
        )
        queue = [_serialize_queue_entry(entry) for entry in queue_rows]

    counts = {key: len(value) for key, value in columns.items()}
    counts["total"] = sum(counts.values())
    counts["cancelled"] = cancelled
    counts["other"] = other
    counts["done_estimated_total"] = float(done_estimated_total)

    return {
        "date": target.isoformat(),
        "columns": columns,
        "counts": counts,
        "appointments": [
            item for key in _COLUMNS for item in columns[key]
        ],
        "queue": queue,
    }

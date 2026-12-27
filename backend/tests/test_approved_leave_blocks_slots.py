"""An approved leave blocks the barber's day in the scheduler.

The legacy writer (`/barber/time-off`) is retired; the supported leave
system is `leave_requests`. The attendance engine already read both tables,
but `_build_employee_day_schedule` — the function every booking path asks
"is this barber workable today?" — consulted only `employee_time_off`. A
barber on approved vacation therefore stayed bookable, which is exactly the
failure the consolidation was supposed to remove.
"""
from datetime import date, timedelta
from decimal import Decimal

from app.models.employee import Employee
from app.models.leave_request import LeaveRequest
from app.services.booking_scheduler import _build_employee_day_schedule

DAY = date(2030, 3, 14)


def _barber(db_session, name="Leave Barber", phone="01077700001"):
    employee = Employee(
        full_name=name,
        phone_primary=phone,
        job_title="barber",
        commission_rate=Decimal("15"),
    )
    db_session.add(employee)
    db_session.commit()
    db_session.refresh(employee)
    return employee


def _schedule(db_session, employee):
    return _build_employee_day_schedule(
        db_session,
        employee=employee,
        booking_date=DAY,
        strict_schedule=True,
    )


def test_approved_leave_blocks_the_day(db_session):
    employee = _barber(db_session, phone="01077700002")
    db_session.add(
        LeaveRequest(
            employee_id=employee.id,
            type="vacation",
            start_date=DAY - timedelta(days=1),
            end_date=DAY + timedelta(days=2),
            reason="إجازة سنوية",
            status="approved",
        )
    )
    db_session.commit()

    assert _schedule(db_session, employee) is None


def test_pending_leave_does_not_block_the_day(db_session):
    """Only a manager-approved leave removes the barber from the board."""
    employee = _barber(db_session, phone="01077700003")
    db_session.add(
        LeaveRequest(
            employee_id=employee.id,
            type="vacation",
            start_date=DAY,
            end_date=DAY,
            reason="طلب معلق",
            status="pending",
        )
    )
    db_session.commit()

    assert _schedule(db_session, employee) is not None


def test_approved_leave_outside_the_day_does_not_block(db_session):
    employee = _barber(db_session, phone="01077700004")
    db_session.add(
        LeaveRequest(
            employee_id=employee.id,
            type="vacation",
            start_date=DAY - timedelta(days=5),
            end_date=DAY - timedelta(days=3),
            reason="انتهت",
            status="approved",
        )
    )
    db_session.commit()

    assert _schedule(db_session, employee) is not None


"""The barber workstation's pause must survive a reload (BWS-05).

`handlePauseTimer` in the workstation hook used to flip a React state variable
and stop a `setInterval`. Nothing was written to the server, so the timer was
rebuilt from `appointments.started_at` on every load — and a barber who had
stepped away for a coffee came back to a clock that had silently counted those
minutes as billable service time.

Pause is now server state on the appointment row:

    timer_paused_at   set while paused, NULL while running
    timer_paused_ms   accumulated paused milliseconds

`GET /appointments/{id}` exposes both next to `started_at`, so the workstation
renders the same timer it would have rendered had it never been reloaded.
"""
import contextlib
from datetime import datetime, timedelta
from decimal import Decimal
from unittest.mock import patch

from app.core.clock import utc_now_naive
from app.models.appointment import Appointment
from app.models.customer import Customer
from app.models.employee import Employee
from app.models.user import User
from tests.helpers import auth_headers, make_user

from fastapi import status as http_status


_DETAIL = "/api/v1/barber/appointments/{}"
_PAUSE = "/api/v1/barber/appointments/{}/timer/pause"
_RESUME = "/api/v1/barber/appointments/{}/timer/resume"


def _barber(db_session, username):
    # Same credential pair `tests.helpers.auth_headers` logs in with: a custom
    # password here would need it threaded through every call site for no gain.
    make_user(db_session, username=username, password="Cashier123", role="barber")
    user = db_session.query(User).filter(User.username == username).first()
    employee = Employee(
        full_name=f"Barber {username}",
        phone_primary=f"012{abs(hash(username)) % 10**10:010d}",
        job_title="barber",
        commission_rate=Decimal("15"),
    )
    db_session.add(employee)
    db_session.commit()
    user.barber_id = employee.id
    db_session.add(user)
    db_session.commit()
    db_session.refresh(user)
    return user, employee


def _appointment(db_session, employee, started=False, status="in_progress"):
    customer = Customer(
        first_name="Timer",
        last_name="Customer",
        phone=f"010{abs(hash(str(employee.id))) % 10**8:08d}",
    )
    db_session.add(customer)
    db_session.commit()
    apt = Appointment(
        customer_id=customer.customer_id,
        barber_id=employee.id,
        appointment_date=utc_now_naive().date(),
        appointment_time=datetime.strptime("12:00", "%H:%M").time(),
        status=status,
        notes="",
        total_estimated_price=Decimal("100"),
        # `in_progress` *without* a start stamp is exactly the row that must
        # refuse a pause: the timer was never running.
        started_at=(utc_now_naive() - timedelta(minutes=5)) if started else None,
    )
    db_session.add(apt)
    db_session.commit()
    db_session.refresh(apt)
    return apt


def _detail(client, headers, apt_id):
    resp = client.get(_DETAIL.format(apt_id), headers=headers)
    assert resp.status_code == http_status.HTTP_200_OK, resp.text
    return resp.json()


@contextlib.contextmanager
def _frozen_clock(*moments):
    """Make the endpoint's clock return the given instants, in order.

    The endpoint reads `app.core.clock.utc_now_naive` through its own module
    namespace, so patching the source module would let the already-bound name
    call through to the real clock and the test would depend on how quickly
    the machine ran between two HTTP calls.
    """
    pending = list(moments)

    def _next():
        return pending.pop(0) if pending else moments[-1]

    with patch("app.api.v1.endpoints.barber_queue.utc_now_naive", side_effect=_next):
        yield


# --------------------------------------------------------------------------
# the transition itself
# --------------------------------------------------------------------------

def test_pause_then_resume_round_trips_the_server_state(client, db_session):
    """A pause is a row write, and the resume returns `timer_paused_at` to NULL.

    90 seconds of paused wall time, asserted as exactly 90_000 ms: the
    endpoint floors the millisecond rather than rounding, so the number is the
    one the frontend adds, not an approximation of it.
    """
    user, employee = _barber(db_session, "pause_owner")
    apt = _appointment(db_session, employee, started=True)
    headers = auth_headers(client, "pause_owner")

    t_pause = utc_now_naive()
    t_resume = t_pause + timedelta(seconds=90)

    with _frozen_clock(t_pause, t_resume):
        paused = client.post(_PAUSE.format(apt.id), headers=headers)
        assert paused.status_code == http_status.HTTP_200_OK, paused.text
        assert paused.json()["timer_paused_at"] is not None

        resumed = client.post(_RESUME.format(apt.id), headers=headers)
        assert resumed.status_code == http_status.HTTP_200_OK, resumed.text

    body = _detail(client, headers, apt.id)
    assert body["timer_paused_at"] is None, "resume must clear the pause stamp"
    assert body["timer_paused_ms"] == 90_000
    assert resumed.json()["timer_paused_ms"] == 90_000

    # The optimistic-locking counter moved: every writer of the row bumps it.
    db_session.refresh(apt)
    assert apt.version > 1
    assert apt.timer_paused_ms == 90_000


def test_a_second_pause_after_a_resume_accumulates(client, db_session):
    """Pause is not a one-shot flag: a service can be paused repeatedly.

    Both stretches must be banked, or the second one silently overwrites the
    first and the barber is under-paid for the time actually spent.
    """
    user, employee = _barber(db_session, "pause_twice")
    apt = _appointment(db_session, employee, started=True)
    headers = auth_headers(client, "pause_twice")

    first_pause = utc_now_naive()
    with _frozen_clock(first_pause, first_pause + timedelta(seconds=60)):
        client.post(_PAUSE.format(apt.id), headers=headers)
        client.post(_RESUME.format(apt.id), headers=headers)

    second_pause = first_pause + timedelta(seconds=30)
    with _frozen_clock(second_pause, second_pause + timedelta(seconds=15)):
        client.post(_PAUSE.format(apt.id), headers=headers)
        client.post(_RESUME.format(apt.id), headers=headers)

    body = _detail(client, headers, apt.id)
    assert body["timer_paused_ms"] == 75_000
    assert body["timer_paused_at"] is None


# --------------------------------------------------------------------------
# the 409s: there has to be something to freeze, and only once
# --------------------------------------------------------------------------

def test_pause_without_a_started_at_is_refused(client, db_session):
    user, employee = _barber(db_session, "pause_never_started")
    apt = _appointment(db_session, employee, started=False)
    headers = auth_headers(client, "pause_never_started")

    resp = client.post(_PAUSE.format(apt.id), headers=headers)

    assert resp.status_code == http_status.HTTP_409_CONFLICT
    db_session.refresh(apt)
    assert apt.timer_paused_at is None
    assert apt.timer_paused_ms == 0


def test_double_pause_is_refused(client, db_session):
    """A double tap on a phone must not move the freeze instant forward, or
    the pause would under-count by the gap between the two taps."""
    user, employee = _barber(db_session, "pause_double")
    apt = _appointment(db_session, employee, started=True)
    headers = auth_headers(client, "pause_double")

    t_pause = utc_now_naive()
    with _frozen_clock(t_pause, t_pause + timedelta(minutes=10)):
        first = client.post(_PAUSE.format(apt.id), headers=headers)
        assert first.status_code == http_status.HTTP_200_OK, first.text

        second = client.post(_PAUSE.format(apt.id), headers=headers)
        assert second.status_code == http_status.HTTP_409_CONFLICT

    db_session.refresh(apt)
    assert apt.timer_paused_at == t_pause
    assert apt.timer_paused_ms == 0


def test_resume_while_running_is_refused(client, db_session):
    user, employee = _barber(db_session, "resume_running")
    apt = _appointment(db_session, employee, started=True)
    headers = auth_headers(client, "resume_running")

    resp = client.post(_RESUME.format(apt.id), headers=headers)

    assert resp.status_code == http_status.HTTP_409_CONFLICT
    db_session.refresh(apt)
    assert apt.timer_paused_ms == 0


def test_timer_endpoints_404_on_an_unknown_appointment(client, db_session):
    user, employee = _barber(db_session, "pause_missing")
    headers = auth_headers(client, "pause_missing")

    pause = client.post(_PAUSE.format(999_999), headers=headers)
    resume = client.post(_RESUME.format(999_999), headers=headers)

    assert pause.status_code == http_status.HTTP_404_NOT_FOUND
    assert resume.status_code == http_status.HTTP_404_NOT_FOUND


# --------------------------------------------------------------------------
# ownership, and what the workstation reads on load
# --------------------------------------------------------------------------

def test_a_barber_cannot_pause_another_barbers_service(client, db_session):
    user, owner = _barber(db_session, "timer_owner")
    _, stranger = _barber(db_session, "timer_stranger")
    apt = _appointment(db_session, owner, started=True)
    headers = auth_headers(client, "timer_stranger")

    resp = client.post(_PAUSE.format(apt.id), headers=headers)

    assert resp.status_code == http_status.HTTP_403_FORBIDDEN
    db_session.refresh(apt)
    assert apt.timer_paused_at is None
    assert apt.timer_paused_ms == 0


def test_a_barber_cannot_resume_another_barbers_pause(client, db_session):
    _, owner = _barber(db_session, "timer_resume_owner")
    _barber(db_session, "timer_resume_stranger")
    apt = _appointment(db_session, owner, started=True)
    owner_headers = auth_headers(client, "timer_resume_owner")
    stranger_headers = auth_headers(client, "timer_resume_stranger")

    paused = client.post(_PAUSE.format(apt.id), headers=owner_headers)
    assert paused.status_code == http_status.HTTP_200_OK, paused.text
    resumed = client.post(_RESUME.format(apt.id), headers=stranger_headers)
    assert resumed.status_code == http_status.HTTP_403_FORBIDDEN

    db_session.refresh(apt)
    assert apt.timer_paused_at is not None


def test_detail_endpoint_exposes_the_pause_state(client, db_session):
    """The workstation rebuilds its timer from this response on every load.

    Before this, the response carried neither field: the hook had nothing to
    restore from, so a reload could only re-derive a running clock. Paused time
    now survives the reload as data.
    """
    user, employee = _barber(db_session, "timer_detail")
    apt = _appointment(db_session, employee, started=True)
    headers = auth_headers(client, "timer_detail")

    before = _detail(client, headers, apt.id)
    assert before["started_at"] is not None
    assert "timer_paused_at" in before
    assert "timer_paused_ms" in before
    assert before["timer_paused_at"] is None
    assert before["timer_paused_ms"] == 0

    t_pause = utc_now_naive()
    with _frozen_clock(t_pause, t_pause):
        paused = client.post(_PAUSE.format(apt.id), headers=headers)
        assert paused.status_code == http_status.HTTP_200_OK, paused.text

    during = _detail(client, headers, apt.id)
    assert during["timer_paused_at"] is not None, "a paused timer must reload as paused"
    assert datetime.fromisoformat(during["timer_paused_at"]) == t_pause

    t_resume = t_pause + timedelta(seconds=42)
    with _frozen_clock(t_resume):
        resumed = client.post(_RESUME.format(apt.id), headers=headers)
        assert resumed.status_code == http_status.HTTP_200_OK, resumed.text

    after = _detail(client, headers, apt.id)
    assert after["timer_paused_at"] is None
    assert after["timer_paused_ms"] == 42_000


def test_never_started_appointment_reports_a_clean_pause_state(client, db_session):
    user, employee = _barber(db_session, "timer_idle")
    apt = _appointment(db_session, employee, started=False)
    headers = auth_headers(client, "timer_idle")

    body = _detail(client, headers, apt.id)

    assert body["started_at"] is None
    assert body["timer_paused_at"] is None
    assert body["timer_paused_ms"] == 0
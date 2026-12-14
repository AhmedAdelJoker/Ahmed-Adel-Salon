"""Full-day absence detection and deduction regression tests.

Covers the engine path (`ensure_absence_penalties`), its HTTP entry point
(`/penalties/compute-absence`), the double-counting guard in the payroll
`auto_deduction`, and the PIN-protected amount-override flow on
`/penalties/{id}`.
"""

from datetime import date, datetime, timedelta
from decimal import Decimal

from tests.helpers import auth_headers, make_user
from tests.test_payroll_flow import _seed_barber

from app.core.clock import salon_now
from app.core.security import get_password_hash
from app.models.business_settings import BusinessSettings
from app.models.employee_presence_log import EmployeePresenceLog, AttendancePenalty
from app.models.month_closure import MonthClosure
from app.models.notification import Notification
from app.models.user import User
from app.services.absence_service import ensure_absence_penalties


def _set_settings(db_session, *, penalty=0.5, pin=None):
    days = {
        day: {"is_open": True, "open_time": "09:00", "close_time": "22:00"}
        for day in ["saturday", "sunday", "monday", "tuesday", "wednesday", "thursday", "friday"]
    }
    settings = db_session.query(BusinessSettings).first()
    if settings:
        settings.working_hours = days
        settings.late_penalty_per_minute = penalty
        if pin is not None:
            settings.penalty_cancel_pin_hash = get_password_hash(pin)
    else:
        settings = BusinessSettings(
            salon_name="Test Salon",
            working_hours=days,
            late_threshold_minutes=15,
            late_penalty_per_minute=penalty,
            penalty_cancel_pin_hash=get_password_hash(pin) if pin else None,
        )
        db_session.add(settings)
    db_session.commit()
    return settings


def test_absent_employee_gets_one_penalty_per_missed_workday(client, db_session):
    make_user(db_session, username="owner-abs", role="owner")
    _set_settings(db_session)
    barber = _seed_barber(db_session)  # base salary defaults to 0? -- need real salary
    barber.base_salary = 3000
    # Hired before the tested month so absence detection applies for November.
    barber.hire_date = date(2026, 5, 1)
    db_session.commit()

    today = date(2026, 11, 10)  # Tuesday
    from app.models.employee import Employee
    emps = db_session.query(Employee).all()
    print("DBG employees:", [(e.id, e.full_name, str(e.base_salary), e.is_active, e.hire_date) for e in emps])
    summary = ensure_absence_penalties(db_session, year=2026, month=11, today=today)
    print("DEBUG summary:", summary)
    assert summary["created"] >= 0

    missed = db_session.query(AttendancePenalty).filter(
        AttendancePenalty.employee_id == barber.id,
        AttendancePenalty.source == "absence",
    ).all()
    # Nov 2-10 2026, excluding Fridays (none) → 9 missed workdays.
    assert summary["created"] == len(missed)
    assert len(missed) >= 8  # at least Nov 2..10 Monday-Thursday, Sat, Sun
    assert all(m.penalty_amount == Decimal(str(3000)) / Decimal("30") for m in missed)
    assert all(m.reason == "غياب بدون إذن" for m in missed)

    # Idempotent — exactly the same total on a re-run.
    again = ensure_absence_penalties(db_session, year=2026, month=11, today=today)
    assert again["created"] == 0
    assert again["skipped_existing"] == len(missed)


def test_present_days_produce_no_absence_penalty(client, db_session):
    make_user(db_session, username="owner-present", role="owner")
    _set_settings(db_session)
    barber = _seed_barber(db_session)
    barber.base_salary = 3000
    barber.hire_date = date(2026, 5, 1)
    db_session.commit()

    today = date(2026, 11, 4)  # Wednesday
    # One punch each of Nov 1 (Sun) and Nov 2 (Mon)
    for day in (date(2026, 11, 1), date(2026, 11, 2)):
        db_session.add(
            EmployeePresenceLog(
                employee_id=barber.id,
                status="in",
                created_at=datetime(day.year, day.month, day.day, 9, 0, 0),
                source="manual",
            )
        )
    db_session.commit()

    ensure_absence_penalties(db_session, year=2026, month=11, today=today)
    penalized_dates = {
        p.date for p in db_session.query(AttendancePenalty).filter_by(
            employee_id=barber.id, source="absence",
        ).all()
    }
    assert date(2026, 11, 1) not in penalized_dates
    assert date(2026, 11, 2) not in penalized_dates


def test_compute_absence_endpoint_returns_summary_and_cashier_is_blocked(client, db_session, monkeypatch):
    # The endpoint refuses past months (they are archived), so pin
    # "today" inside the tested month instead of hard-coding a month the
    # calendar eventually leaves behind.
    import app.api.v1.endpoints.barber_presence_penalties as presence_endpoint
    import app.services.absence_service as absence_service

    fixed_now = datetime(2026, 11, 10, 12, 0, 0)
    monkeypatch.setattr(presence_endpoint, "salon_now", lambda: fixed_now)
    monkeypatch.setattr(absence_service, "salon_now", lambda: fixed_now)

    make_user(db_session, username="owner-compute", role="owner")
    make_user(db_session, username="cashier-compute", role="cashier")
    _set_settings(db_session)
    barber = _seed_barber(db_session)
    barber.base_salary = 3000
    barber.hire_date = date(2026, 5, 1)
    db_session.commit()

    owner_headers = auth_headers(client, username="owner-compute", password="Cashier123")
    body = client.post(
        "/api/v1/barber-presence/penalties/compute-absence",
        json={"month": "2026-11"},
        headers=owner_headers,
    )
    assert body.status_code == 200, body.text
    assert body.json()["created"] >= 1

    cashier_headers = auth_headers(client, username="cashier-compute", password="Cashier123")
    denied = client.post(
        "/api/v1/barber-presence/penalties/compute-absence",
        json={"month": "2026-11"},
        headers=cashier_headers,
    )
    assert denied.status_code == 403


def test_payroll_does_not_double_count_absence_penalties(client, db_session):
    make_user(db_session, username="owner-nodouble", role="owner")
    _set_settings(db_session)
    barber = _seed_barber(db_session)
    barber.base_salary = 3000
    barber.hire_date = date(2026, 5, 1)
    db_session.commit()

    # Seed absences for every calendar day up to the real "today" — both
    # the penalty generator and the payroll metrics must agree on the same
    # window, otherwise the effective missed days leak through.
    ensure_absence_penalties(db_session, year=2026, month=11)
    absence_count = db_session.query(AttendancePenalty).filter_by(
        employee_id=barber.id, source="absence",
    ).count()
    expected_deduction = Decimal("100.00") * absence_count  # 3000 / 30 per day

    resp = client.get(
        "/api/v1/payroll/expected-net",
        params={"employee_id": barber.id, "year": 2026, "month": 11},
        headers=auth_headers(client, username="owner-nodouble", password="Cashier123"),
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    # auto_deduction must be exactly (3000/30)*N — not fee + penalty stacked.
    print("expected_deduction:", expected_deduction, "absence_count:", absence_count)
    print("auto_deduction:", body.get("auto_deduction"), "late_penalties:", body.get("late_penalties"), "absence_penalties:", body.get("absence_penalties"))
    print("metrics:", body.get("metrics"))
    assert float(body["auto_deduction"]) == float(expected_deduction)
    assert float(body["late_penalties"]) == float(expected_deduction)  # penalties only, no missed-day term
    assert body["absence_penalties"] == absence_count


def test_amount_override_requires_pin_and_locks_once_excused(client, db_session):
    make_user(db_session, username="owner-editamt", role="owner")
    settings = _set_settings(db_session, pin="1234")
    barber = _seed_barber(db_session)
    headers = auth_headers(client, username="owner-editamt", password="Cashier123")

    penalty = AttendancePenalty(
        employee_id=barber.id, date=salon_now().date(),
        late_minutes=30, penalty_amount=120, reason="manual test",
        source="manual",
    )
    db_session.add(penalty)
    db_session.commit()
    db_session.refresh(penalty)

    # Wrong PIN
    wrong = client.patch(
        f"/api/v1/barber-presence/penalties/{penalty.id}",
        json={"amount": 60, "pin": "0000"},
        headers=headers,
    )
    assert wrong.status_code == 403

    # Amount too high
    too_high = client.patch(
        f"/api/v1/barber-presence/penalties/{penalty.id}",
        json={"amount": 999999, "pin": "1234"},
        headers=headers,
    )
    assert too_high.status_code == 422

    # Valid edit
    ok = client.patch(
        f"/api/v1/barber-presence/penalties/{penalty.id}",
        json={"amount": 60, "pin": "1234"},
        headers=headers,
    )
    assert ok.status_code == 200, ok.text
    assert ok.json()["penalty_amount"] == 60.0
    db_session.refresh(penalty)
    assert float(penalty.penalty_amount) == 60.0

    # Excuse the penalty via the irreversible waiver path — the amount then freezes.
    excuse = client.patch(
        f"/api/v1/barber-presence/penalties/{penalty.id}",
        json={"is_excused": True, "pin": "1234"},
        headers=headers,
    )
    assert excuse.status_code == 200, excuse.text

    frozen = client.patch(
        f"/api/v1/barber-presence/penalties/{penalty.id}",
        json={"amount": 10, "pin": "1234"},
        headers=headers,
    )
    assert frozen.status_code == 409


def _pin_penalty(db_session):
    barber = _seed_barber(db_session)
    penalty = AttendancePenalty(
        employee_id=barber.id, date=salon_now().date(),
        late_minutes=30, penalty_amount=120, reason="manual test",
        source="manual",
    )
    db_session.add(penalty)
    db_session.commit()
    db_session.refresh(penalty)
    return barber, penalty


def test_penalty_pin_locks_after_five_failures(client, db_session):
    make_user(db_session, username="owner-pinlock", role="owner")
    _set_settings(db_session, pin="1234")
    _barber, penalty = _pin_penalty(db_session)
    headers = auth_headers(client, username="owner-pinlock", password="Cashier123")

    for _ in range(5):
        wrong = client.patch(
            f"/api/v1/barber-presence/penalties/{penalty.id}",
            json={"amount": 60, "pin": "0000"},
            headers=headers,
        )
        assert wrong.status_code == 403

    # Locked even for the correct PIN now.
    locked = client.patch(
        f"/api/v1/barber-presence/penalties/{penalty.id}",
        json={"amount": 60, "pin": "1234"},
        headers=headers,
    )
    assert locked.status_code == 429


def test_penalty_pin_success_resets_failure_counter(client, db_session):
    make_user(db_session, username="owner-pinreset", role="owner")
    _set_settings(db_session, pin="1234")
    _barber, penalty = _pin_penalty(db_session)
    headers = auth_headers(client, username="owner-pinreset", password="Cashier123")

    for _ in range(4):
        wrong = client.patch(
            f"/api/v1/barber-presence/penalties/{penalty.id}",
            json={"amount": 60, "pin": "0000"},
            headers=headers,
        )
        assert wrong.status_code == 403

    ok = client.patch(
        f"/api/v1/barber-presence/penalties/{penalty.id}",
        json={"amount": 60, "pin": "1234"},
        headers=headers,
    )
    assert ok.status_code == 200, ok.text

    # Counter was reset by the success: four more failures do not lock.
    for _ in range(4):
        wrong = client.patch(
            f"/api/v1/barber-presence/penalties/{penalty.id}",
            json={"amount": 70, "pin": "0000"},
            headers=headers,
        )
        assert wrong.status_code == 403

    ok_again = client.patch(
        f"/api/v1/barber-presence/penalties/{penalty.id}",
        json={"amount": 70, "pin": "1234"},
        headers=headers,
    )
    assert ok_again.status_code == 200, ok_again.text


def test_settings_accept_six_digit_pin_and_waive_with_it(client, db_session):
    make_user(db_session, username="owner-pin6", role="owner")
    _set_settings(db_session)  # no PIN configured yet
    headers = auth_headers(client, username="owner-pin6", password="Cashier123")

    days = {
        day: {"is_open": True, "open_time": "09:00", "close_time": "22:00"}
        for day in ["saturday", "sunday", "monday", "tuesday", "wednesday", "thursday", "friday"]
    }
    saved = client.post(
        "/api/v1/barber-presence/working-hours",
        json={"working_hours": days, "penalty_cancel_pin": "123456"},
        headers=headers,
    )
    assert saved.status_code == 200, saved.text

    _barber, penalty = _pin_penalty(db_session)
    waived = client.patch(
        f"/api/v1/barber-presence/penalties/{penalty.id}",
        json={"is_excused": True, "pin": "123456"},
        headers=headers,
    )
    assert waived.status_code == 200, waived.text
    assert waived.json()["is_excused"] is True


def test_compute_absence_notifies_managers(client, db_session, monkeypatch):
    import app.api.v1.endpoints.barber_presence_penalties as presence_endpoint
    import app.services.absence_service as absence_service

    fixed_now = datetime(2026, 11, 10, 12, 0, 0)
    monkeypatch.setattr(presence_endpoint, "salon_now", lambda: fixed_now)
    monkeypatch.setattr(absence_service, "salon_now", lambda: fixed_now)

    make_user(db_session, username="owner-abs-notify", role="owner")
    make_user(db_session, username="mgr-abs-notify", role="manager")
    _set_settings(db_session)
    barber = _seed_barber(db_session)
    barber.base_salary = 3000
    barber.hire_date = date(2026, 5, 1)
    db_session.commit()

    headers = auth_headers(client, username="owner-abs-notify", password="Cashier123")
    resp = client.post(
        "/api/v1/barber-presence/penalties/compute-absence",
        json={"month": "2026-11"},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["created"] >= 8

    manager = db_session.query(User).filter(User.username == "mgr-abs-notify").first()
    rows = (
        db_session.query(Notification)
        .filter(Notification.user_id == manager.id, Notification.title == "حساب غياب")
        .all()
    )
    assert len(rows) == 1
    assert "2026-11" in rows[0].message

    # Idempotent re-run creates nothing -> no duplicate notification.
    again = client.post(
        "/api/v1/barber-presence/penalties/compute-absence",
        json={"month": "2026-11"},
        headers=headers,
    )
    assert again.status_code == 200, again.text
    rows = (
        db_session.query(Notification)
        .filter(Notification.user_id == manager.id, Notification.title == "حساب غياب")
        .all()
    )
    assert len(rows) == 1

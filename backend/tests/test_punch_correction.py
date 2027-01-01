"""Punch correction/removal + ledger-sourced analytics penalties.

A wrong punch used to need a hand-run SQL fix. Corrections now run
through the engine: the resulting day must keep a valid state sequence,
lateness is recomputed from the corrected stamp, and the auto-penalty
the original punch created is healed so payroll, the penalties tab and
analytics agree. Locked months stay frozen.
"""

from datetime import datetime, timedelta

from app.core.clock import salon_now, salon_to_utc_naive
from app.models.activity_log import ActivityLog
from app.models.notification import Notification
from app.models.user import User
from app.models.employee_presence_log import AttendancePenalty, EmployeePresenceLog
from tests.helpers import auth_headers, make_user
from tests.test_attendance_engine import _seed_settings
from tests.test_absence_today import _create_employee


def _setup(client, db_session, username, password="Ownerc123"):
    make_user(db_session, username=username, password=password, role="owner")
    _seed_settings(db_session, open_time="09:00", close_time="22:00", late_threshold=15, penalty=0.5)
    return auth_headers(client, username, password)


def _punch(client, headers, employee_id, status_type, hhmm, *, today, late_reason=None):
    params = {
        "employee_id": employee_id,
        "status_type": status_type,
        "timestamp": f"{today.isoformat()}T{hhmm}:00",
    }
    if late_reason:
        params["late_reason"] = late_reason
    resp = client.post("/api/v1/barber-presence/register", params=params, headers=headers)
    assert resp.status_code == 200, resp.text
    return resp


def _only_log(db_session, employee_id):
    rows = (
        db_session.query(EmployeePresenceLog)
        .filter(EmployeePresenceLog.employee_id == employee_id)
        .order_by(EmployeePresenceLog.id.asc())
        .all()
    )
    assert len(rows) == 1
    return rows[0]


def _penalties(db_session, employee_id):
    return (
        db_session.query(AttendancePenalty)
        .filter(AttendancePenalty.employee_id == employee_id)
        .order_by(AttendancePenalty.id.asc())
        .all()
    )


def test_correction_to_on_time_removes_penalty(client, db_session):
    headers = _setup(client, db_session, "corr_owner_a")
    emp = _create_employee(db_session, "تصحيح الوقت")
    today = salon_now().date()

    _punch(client, headers, emp.id, "in", "09:20", today=today, late_reason="زحمة مواصلات")
    log = _only_log(db_session, emp.id)
    assert log.is_late is True
    pens = _penalties(db_session, emp.id)
    assert len(pens) == 1 and float(pens[0].penalty_amount) == 10.0

    resp = client.patch(
        f"/api/v1/barber-presence/logs/{log.id}/correct",
        json={
            "timestamp": f"{today.isoformat()}T09:05:00",
            "reason": "البصمة متأخرة من الجهاز، الحضور الفعلي 09:05",
        },
        headers=headers,
    )
    assert resp.status_code == 200, resp.text

    db_session.refresh(log)
    assert log.is_late is False
    assert _penalties(db_session, emp.id) == []

    audits = (
        db_session.query(ActivityLog)
        .filter(ActivityLog.action == "CORRECT_ATTENDANCE")
        .all()
    )
    assert len(audits) == 1


def test_correction_into_late_creates_penalty(client, db_session):
    headers = _setup(client, db_session, "corr_owner_b")
    emp = _create_employee(db_session, "تصحيح متأخر")
    today = salon_now().date()

    _punch(client, headers, emp.id, "in", "09:05", today=today)
    log = _only_log(db_session, emp.id)
    assert _penalties(db_session, emp.id) == []

    resp = client.patch(
        f"/api/v1/barber-presence/logs/{log.id}/correct",
        json={
            "timestamp": f"{today.isoformat()}T09:25:00",
            "late_reason": "مواصلات",
            "reason": "الوقت المسجل يدوياً خطأ، البصمة الفعلية 09:25",
        },
        headers=headers,
    )
    assert resp.status_code == 200, resp.text

    db_session.refresh(log)
    assert log.is_late is True
    assert int(log.late_minutes) == 25
    pens = _penalties(db_session, emp.id)
    assert len(pens) == 1
    assert int(pens[0].late_minutes) == 25
    assert float(pens[0].penalty_amount) == 12.5


def test_remove_punch_heals_its_penalty(client, db_session):
    headers = _setup(client, db_session, "corr_owner_c")
    emp = _create_employee(db_session, "حذف بصمة")
    today = salon_now().date()

    _punch(client, headers, emp.id, "in", "09:20", today=today, late_reason="زحمة")
    log = _only_log(db_session, emp.id)
    assert len(_penalties(db_session, emp.id)) == 1

    resp = client.delete(
        f"/api/v1/barber-presence/logs/{log.id}",
        params={"reason": "بصمة مكررة من الجهاز بعد إعادة التشغيل"},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text

    assert (
        db_session.query(EmployeePresenceLog)
        .filter(EmployeePresenceLog.id == log.id)
        .first()
        is None
    )
    assert _penalties(db_session, emp.id) == []


def test_correction_in_locked_month_rejected(client, db_session):
    headers = _setup(client, db_session, "corr_owner_d")
    emp = _create_employee(db_session, "شهر مقفول")
    today = salon_now().date()
    prev = today.replace(day=1) - timedelta(days=1)

    log = EmployeePresenceLog(
        employee_id=emp.id,
        status="in",
        source="manual",
        created_at=salon_to_utc_naive(datetime(prev.year, prev.month, prev.day, 9, 20)),
        is_late=True,
        late_minutes=20,
    )
    db_session.add(log)
    db_session.commit()
    db_session.refresh(log)

    resp = client.patch(
        f"/api/v1/barber-presence/logs/{log.id}/correct",
        json={
            "timestamp": f"{prev.isoformat()}T09:05:00",
            "reason": "محاولة تصحيح في شهر مقفول",
        },
        headers=headers,
    )
    assert resp.status_code == 409, resp.text


def test_correction_breaking_sequence_rejected(client, db_session):
    headers = _setup(client, db_session, "corr_owner_e")
    emp = _create_employee(db_session, "ترتيب البصمات")
    today = salon_now().date()

    _punch(client, headers, emp.id, "in", "09:05", today=today)
    _punch(client, headers, emp.id, "out", "17:00", today=today)
    check_in = (
        db_session.query(EmployeePresenceLog)
        .filter(
            EmployeePresenceLog.employee_id == emp.id,
            EmployeePresenceLog.status == "in",
        )
        .first()
    )

    resp = client.patch(
        f"/api/v1/barber-presence/logs/{check_in.id}/correct",
        json={
            "status_type": "out",
            "reason": "محاولة تحويل الحضور لانصراف",
        },
        headers=headers,
    )
    assert resp.status_code == 400, resp.text


def test_analytics_penalty_amount_reads_the_ledger(client, db_session):
    headers = _setup(client, db_session, "corr_owner_f")
    emp = _create_employee(db_session, "جزاءات الدفتر")
    today = salon_now().date()

    _punch(client, headers, emp.id, "in", "09:20", today=today, late_reason="زحمة")
    pens = _penalties(db_session, emp.id)
    assert len(pens) == 1

    # Simulate a PIN-approved amount edit + a separately waived penalty:
    # the recomputed minutes*rate figure (10.0) must NOT win over the ledger.
    pens[0].penalty_amount = 33
    db_session.add(
        AttendancePenalty(
            employee_id=emp.id,
            date=today,
            late_minutes=100,
            penalty_amount=50,
            is_excused=True,
            source="manual",
        )
    )
    db_session.commit()

    resp = client.get(
        f"/api/v1/barber-presence/analytics?year_month={today.strftime('%Y-%m')}",
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    row = next(r for r in resp.json()["employees"] if r["employee_id"] == emp.id)
    assert float(row["penalty_amount"]) == 33.0


def test_current_includes_logs_today_for_timeline(client, db_session):
    headers = _setup(client, db_session, "corr_owner_g")
    emp = _create_employee(db_session, "خط اليوم")
    today = salon_now().date()

    _punch(client, headers, emp.id, "in", "09:05", today=today)
    _punch(client, headers, emp.id, "break", "13:00", today=today)

    resp = client.get("/api/v1/barber-presence/current", headers=headers)
    assert resp.status_code == 200, resp.text
    row = next(r for r in resp.json() if r["employee_id"] == emp.id)
    assert [log["status"] for log in row["logs_today"]] == ["in", "break"]


def test_late_punch_notifies_managers(client, db_session):
    headers = _setup(client, db_session, "corr_owner_h")
    make_user(db_session, username="late_mgr", role="manager")
    manager = (
        db_session.query(User).filter(User.username == "late_mgr").first()
    )
    today = salon_now().date()

    late_emp = _create_employee(db_session, "موظف متأخر")
    _punch(client, headers, late_emp.id, "in", "09:20", today=today, late_reason="زحمة")
    rows = (
        db_session.query(Notification)
        .filter(Notification.user_id == manager.id)
        .all()
    )
    assert len(rows) == 1
    assert "تأخر 20 دقيقة" in rows[0].message

    on_time_emp = _create_employee(db_session, "موظف منتظم")
    _punch(client, headers, on_time_emp.id, "in", "09:05", today=today)
    rows = (
        db_session.query(Notification)
        .filter(Notification.user_id == manager.id)
        .all()
    )
    assert len(rows) == 1


def test_third_late_in_window_triggers_repeat_alert(client, db_session):
    headers = _setup(client, db_session, "corr_owner_j")
    make_user(db_session, username="late_mgr2", role="manager")
    manager = db_session.query(User).filter(User.username == "late_mgr2").first()
    emp = _create_employee(db_session, "متكرر التأخير")
    today = salon_now().date()

    # Two earlier late arrivals inside the rolling 30-day window.
    for days_ago in (1, 2):
        d = today - timedelta(days=days_ago)
        late_dt = datetime.combine(d, datetime.min.time()).replace(hour=9, minute=25)
        db_session.add(
            EmployeePresenceLog(
                employee_id=emp.id,
                status="in",
                source="manual",
                is_late=True,
                late_minutes=25,
                created_at=salon_to_utc_naive(late_dt),
            )
        )
    db_session.commit()

    _punch(client, headers, emp.id, "in", "09:25", today=today, late_reason="زحمة")

    rows = (
        db_session.query(Notification)
        .filter(
            Notification.user_id == manager.id,
            Notification.title == "تكرار تأخير",
        )
        .all()
    )
    assert len(rows) == 1
    assert "متكرر التأخير" in rows[0].message

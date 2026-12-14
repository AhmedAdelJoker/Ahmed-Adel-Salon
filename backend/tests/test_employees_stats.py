from datetime import date, datetime, time, timedelta, timezone

from app.core.clock import salon_now
from app.models.activity_log import ActivityLog
from app.models.employee import Employee
from app.models.employee_document import EmployeeDocument
from app.models.employee_time_off import EmployeeTimeOff
from app.models.leave_request import LeaveRequest
from tests.helpers import auth_headers, make_user


def _owner(client, db_session):
    owner = make_user(db_session, username="owner_stats", role="owner")
    return owner, auth_headers(client, username="owner_stats")


def _seed(db_session, name, phone, status="active", **kwargs):
    emp = Employee(
        full_name=name,
        phone_primary=phone,
        job_title=kwargs.pop("job_title", "barber"),
        status=status,
        is_active=(status == "active"),
        **kwargs,
    )
    db_session.add(emp)
    db_session.commit()
    db_session.refresh(emp)
    return emp


def test_stats_requires_auth(client):
    resp = client.get("/api/v1/employees/stats")
    assert resp.status_code in (401, 403)


def test_on_leave_today_comes_from_leave_tables_not_suspended(client, db_session):
    """`suspended` is an administrative state, never a leave.

    "On leave today" is the union of approved leave requests covering the
    salon's today and today's time-off rows, one count per person. A
    suspended employee with no leave row counts as suspended only.
    """
    _, headers = _owner(client, db_session)
    today = salon_now().date()

    approved = _seed(db_session, "Approved Leave", "01110000001")
    db_session.add(
        LeaveRequest(
            employee_id=approved.id,
            type="vacation",
            start_date=today - timedelta(days=1),
            end_date=today + timedelta(days=1),
            status="approved",
        )
    )

    pending = _seed(db_session, "Pending Leave", "01110000002")
    db_session.add(
        LeaveRequest(
            employee_id=pending.id,
            type="vacation",
            start_date=today - timedelta(days=1),
            end_date=today + timedelta(days=1),
            status="pending",
        )
    )

    time_off = _seed(db_session, "Time Off Today", "01110000003")
    db_session.add(EmployeeTimeOff(employee_id=time_off.id, off_date=today))

    both = _seed(db_session, "Leave And Time Off", "01110000004")
    db_session.add(
        LeaveRequest(
            employee_id=both.id,
            type="sick",
            start_date=today,
            end_date=today,
            status="approved",
        )
    )
    db_session.add(EmployeeTimeOff(employee_id=both.id, off_date=today))

    _seed(db_session, "Suspended One", "01110000005", status="suspended")
    db_session.commit()

    resp = client.get("/api/v1/employees/stats", headers=headers)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["onLeaveToday"] == 3
    assert body["suspended"] == 1


def test_stats_contracts_expiring_and_documents_expired(client, db_session):
    _, headers = _owner(client, db_session)
    today = salon_now().date()

    soon = _seed(
        db_session,
        "Contract Soon",
        "01110000011",
        contract_end_date=today + timedelta(days=10),
    )
    _seed(
        db_session,
        "Contract Later",
        "01110000012",
        contract_end_date=today + timedelta(days=90),
    )
    resigned_soon = _seed(
        db_session,
        "Resigned Soon",
        "01110000013",
        status="resigned",
        contract_end_date=today + timedelta(days=5),
    )

    def doc(employee_id, title, expiry):
        db_session.add(
            EmployeeDocument(
                employee_id=employee_id,
                title=title,
                file_url=f"/uploads/{title}.pdf",
                expiry_date=expiry,
            )
        )

    doc(soon.id, "expired-id", datetime.combine(today - timedelta(days=1), time.min))
    doc(resigned_soon.id, "expired-while-gone", datetime.combine(today - timedelta(days=2), time.min))
    doc(soon.id, "still-valid", datetime.combine(today + timedelta(days=30), time.min))
    db_session.commit()

    resp = client.get("/api/v1/employees/stats", headers=headers)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["contractsExpiring30"] == 1
    assert body["documentsExpired"] == 1


def test_activity_returns_employee_audit_newest_first(client, db_session):
    owner, headers = _owner(client, db_session)
    emp = _seed(db_session, "Timeline Person", "01110000021")
    other = _seed(db_session, "Someone Else", "01110000022")

    base = datetime(2026, 1, 1, 9, 0, tzinfo=timezone.utc)
    db_session.add_all(
        [
            ActivityLog(
                user_id=owner.id,
                action="archive_employee",
                entity_type="employee",
                entity_id=emp.id,
                created_at=base,
            ),
            ActivityLog(
                user_id=owner.id,
                action="restore_employee",
                entity_type="employee",
                entity_id=emp.id,
                created_at=base + timedelta(days=1),
            ),
            ActivityLog(
                user_id=owner.id,
                action="archive_employee",
                entity_type="employee",
                entity_id=other.id,
                created_at=base + timedelta(days=2),
            ),
        ]
    )
    db_session.commit()

    resp = client.get(f"/api/v1/employees/{emp.id}/activity", headers=headers)
    assert resp.status_code == 200, resp.text
    rows = resp.json()
    assert [r["action"] for r in rows] == ["restore_employee", "archive_employee"]
    assert rows[0]["actor"] == owner.full_name

    missing = client.get("/api/v1/employees/999999/activity", headers=headers)
    assert missing.status_code == 404

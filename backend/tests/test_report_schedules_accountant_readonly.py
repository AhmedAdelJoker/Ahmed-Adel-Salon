"""Accountant read-only boundary on report schedules.

`deps.py:65-68` declares the accountant read/audit only, yet all five
`/report-schedules` write routes (create, update, delete, run-now, run-due)
still admitted them — including schedules for `payroll_archive` exports. This
pins the same `require_manage_employees` gate used across the payroll surface
while keeping GET /report-schedules open to accountants.
"""

from app.models.report_schedule import ReportSchedule
from tests.helpers import auth_headers, make_user


def _user(client, db_session, username, role):
    user = make_user(db_session, username=username, password="Ownerpass1", role=role)
    return user, auth_headers(client, username=username, password="Ownerpass1")


def _payload(**overrides):
    payload = {
        "name": "تقرير دوري",
        "frequency": "daily",
        "channel": "notification",
        "report_type": "payroll_archive",
    }
    payload.update(overrides)
    return payload


def test_accountant_cannot_write_report_schedules(client, db_session):
    acct, acct_headers = _user(client, db_session, "rs-acct", "accountant")
    mgr, mgr_headers = _user(client, db_session, "rs-mgr", "manager")

    assert client.post("/api/v1/report-schedules", json=_payload(), headers=acct_headers).status_code == 403
    assert db_session.query(ReportSchedule).count() == 0

    created = client.post("/api/v1/report-schedules", json=_payload(), headers=mgr_headers)
    assert created.status_code == 200, created.text
    sid = created.json()["id"]

    assert client.get("/api/v1/report-schedules", headers=acct_headers).status_code == 200
    assert client.put(f"/api/v1/report-schedules/{sid}", json={"name": "معدّل"}, headers=acct_headers).status_code == 403
    assert client.post(f"/api/v1/report-schedules/{sid}/run-now", headers=acct_headers).status_code == 403
    assert client.post("/api/v1/report-schedules/run-due", headers=acct_headers).status_code == 403
    assert client.delete(f"/api/v1/report-schedules/{sid}", headers=acct_headers).status_code == 403

    db_session.expire_all()
    assert db_session.query(ReportSchedule).count() == 1
    assert db_session.query(ReportSchedule).filter_by(id=sid).one().name == "تقرير دوري"

    assert client.put(f"/api/v1/report-schedules/{sid}", json={"name": "معدّل"}, headers=mgr_headers).status_code == 200
    assert client.delete(f"/api/v1/report-schedules/{sid}", headers=mgr_headers).status_code == 204

"""Payroll archive keyset pagination + analytics roll-up contract.

Cursor mode pins (period_year, period_month, id) of the last row served, so
deep paging neither skips nor repeats rows across records that share a
period — the ambiguity the old offset ordering had. Aggregates must keep
covering the whole filtered set on every cursor page, and the monthly
analytics endpoint must answer identically from the roll-up view or the
live fallback.
"""

import base64
import json
from decimal import Decimal

from app.models.employee import Employee
from app.models.payroll_record import PayrollRecord
from tests.helpers import auth_headers, make_user


def _user(client, db_session, username, role="owner"):
    make_user(db_session, username=username, role=role)
    return auth_headers(client, username=username)


def _employee(db_session, name, phone):
    employee = Employee(full_name=name, phone_primary=phone, job_title="barber", is_active=True)
    db_session.add(employee)
    db_session.commit()
    db_session.refresh(employee)
    return employee


def _record(db_session, employee, *, month, year, net, status="calculated"):
    record = PayrollRecord(
        employee_id=employee.id,
        employee_name_snapshot=employee.full_name,
        role_snapshot="BARBER",
        period_month=month,
        period_year=year,
        base_salary=Decimal(net),
        commission_amount=Decimal("0"),
        bonus_amount=Decimal("0"),
        deduction_amount=Decimal("0"),
        advance_amount=Decimal("0"),
        net_salary=Decimal(net),
        status=status,
    )
    db_session.add(record)
    db_session.commit()
    db_session.refresh(record)
    return record


def _seed(db_session):
    """Five records whose DESC archive order is [r5, r4, r2, r1, r3].

    Two records share 2026-03 — the tie the id tiebreaker must resolve.
    """
    first = _employee(db_session, "Cursor One", "01009007701")
    second = _employee(db_session, "Cursor Two", "01009007702")
    r1 = _record(db_session, first, month=1, year=2026, net="100", status="paid")
    r2 = _record(db_session, first, month=2, year=2026, net="200", status="paid")
    r3 = _record(db_session, second, month=12, year=2025, net="300")
    r4 = _record(db_session, first, month=3, year=2026, net="400", status="paid")
    r5 = _record(db_session, second, month=3, year=2026, net="500", status="cancelled")
    return [r1, r2, r3, r4, r5]


def _ids(body):
    return [item["id"] for item in body["items"]]


def test_cursor_walk_matches_offset_order_without_repeats(client, db_session):
    headers = _user(client, db_session, "cursor-owner")
    records = _seed(db_session)
    expected = [records[4].id, records[3].id, records[1].id, records[0].id, records[2].id]

    offset = client.get("/api/v1/payroll/archive?limit=100", headers=headers)
    assert offset.status_code == 200, offset.text
    assert _ids(offset.json()) == expected
    # Offset mode is unchanged: no cursor token, has_more derived from total.
    assert offset.json()["nextCursor"] is None
    assert offset.json()["hasMore"] is False

    walked = []
    cursor = None
    pages = 0
    while True:
        url = "/api/v1/payroll/archive?limit=2" + (f"&cursor={cursor}" if cursor else "")
        page = client.get(url, headers=headers)
        assert page.status_code == 200, page.text
        body = page.json()
        pages += 1
        walked.extend(_ids(body))
        # Aggregates always cover the whole filtered set, not the window.
        assert float(body["filteredNetTotal"]) == 1000.0
        assert body["total"] == 5
        if body["nextCursor"] is None:
            assert body["hasMore"] is False
            break
        assert body["hasMore"] is True
        cursor = body["nextCursor"]
        assert pages < 10  # the walk must terminate

    assert walked == expected
    assert len(set(walked)) == len(walked)


def test_cursor_respects_filters_and_aggregates(client, db_session):
    headers = _user(client, db_session, "cursor-filter-owner")
    _seed(db_session)

    first = client.get("/api/v1/payroll/archive?status=paid&limit=2", headers=headers)
    assert first.status_code == 200, first.text
    body = first.json()
    assert float(body["filteredNetTotal"]) == 700.0  # 400 + 200 + 100, cancelled excluded
    assert body["total"] == 3

    second = client.get(
        f"/api/v1/payroll/archive?status=paid&limit=2&cursor={body['nextCursor']}", headers=headers
    )
    assert second.status_code == 200, second.text
    assert len(second.json()["items"]) == 1
    assert set(_ids(second.json())).isdisjoint(_ids(body))
    assert float(second.json()["filteredNetTotal"]) == 700.0
    assert second.json()["nextCursor"] is None


def test_malformed_cursors_are_client_errors(client, db_session):
    headers = _user(client, db_session, "cursor-bad-owner")
    _seed(db_session)

    garbage = client.get("/api/v1/payroll/archive?cursor=not-a-cursor!!", headers=headers)
    assert garbage.status_code == 400

    wrong_shape = base64.urlsafe_b64encode(json.dumps({"x": 1}).encode()).decode()
    shaped = client.get(f"/api/v1/payroll/archive?cursor={wrong_shape}", headers=headers)
    assert shaped.status_code == 400

    bad_month = base64.urlsafe_b64encode(json.dumps({"v": 1, "y": 2026, "m": 13, "i": 1}).encode()).decode()
    ranged = client.get(f"/api/v1/payroll/archive?cursor={bad_month}", headers=headers)
    assert ranged.status_code == 400


def test_monthly_analytics_rollup_and_refresh_gate(client, db_session):
    headers = _user(client, db_session, "analytics-owner")
    _seed(db_session)

    response = client.get("/api/v1/payroll/analytics/monthly?year=2026", headers=headers)
    assert response.status_code == 200, response.text
    rows = {(row["periodMonth"]): row for row in response.json()}
    march = rows[3]
    assert march["totalRecords"] == 2
    assert march["paidCount"] == 1
    assert float(march["paidTotal"]) == 400.0
    # The cancelled 500 counts as a record, never as money.
    assert float(march["activeNetTotal"]) == 400.0
    assert float(march["averageNet"]) == 400.0
    assert float(rows[1]["paidTotal"]) == 100.0

    refreshed = client.post("/api/v1/payroll/analytics/refresh", headers=headers)
    assert refreshed.status_code == 200, refreshed.text
    # SQLite roll-ups are live views: nothing to refresh, still a success.
    assert refreshed.json()["refreshed"] == []

    manager = _user(client, db_session, "analytics-manager", role="manager")
    forbidden = client.post("/api/v1/payroll/analytics/refresh", headers=manager)
    assert forbidden.status_code == 403

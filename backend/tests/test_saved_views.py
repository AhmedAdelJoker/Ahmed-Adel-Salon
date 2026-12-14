"""Per-user saved views: ownership, naming conflicts, kind scoping."""

from tests.helpers import auth_headers, make_user


def _headers(client, db_session, username, role="owner"):
    make_user(db_session, username=username, role=role)
    return auth_headers(client, username=username)


def test_saved_views_crud_and_ownership(client, db_session):
    owner = _headers(client, db_session, "sv-owner")
    other = _headers(client, db_session, "sv-other")

    created = client.post(
        "/api/v1/saved-views",
        json={"kind": "reports", "name": "أسبوعي", "payload": {"preset": "week"}},
        headers=owner,
    )
    assert created.status_code == 201, created.text
    view_id = created.json()["id"]
    assert created.json()["payload"] == {"preset": "week"}

    duplicate = client.post(
        "/api/v1/saved-views",
        json={"kind": "reports", "name": "أسبوعي", "payload": {}},
        headers=owner,
    )
    assert duplicate.status_code == 409, duplicate.text

    mine = client.get("/api/v1/saved-views?kind=reports", headers=owner)
    assert mine.status_code == 200, mine.text
    assert [row["id"] for row in mine.json()] == [view_id]

    theirs = client.get("/api/v1/saved-views?kind=reports", headers=other)
    assert theirs.status_code == 200, theirs.text
    assert theirs.json() == []

    foreign_update = client.put(
        f"/api/v1/saved-views/{view_id}", json={"name": "خطف"}, headers=other
    )
    assert foreign_update.status_code == 404, foreign_update.text

    updated = client.put(
        f"/api/v1/saved-views/{view_id}",
        json={"payload": {"preset": "month", "view": "employees"}},
        headers=owner,
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["payload"]["view"] == "employees"

    deleted = client.delete(f"/api/v1/saved-views/{view_id}", headers=owner)
    assert deleted.status_code == 204, deleted.text
    assert client.get("/api/v1/saved-views", headers=owner).json() == []


def test_saved_views_payroll_kind_is_separate(client, db_session):
    headers = _headers(client, db_session, "sv-payroll-owner")
    created = client.post(
        "/api/v1/saved-views",
        json={
            "kind": "payroll",
            "name": "ديسمبر",
            "payload": {"period": {"month": 12, "year": 2026}, "status": "paid"},
        },
        headers=headers,
    )
    assert created.status_code == 201, created.text

    payroll_views = client.get("/api/v1/saved-views?kind=payroll", headers=headers)
    assert payroll_views.status_code == 200, payroll_views.text
    assert [row["name"] for row in payroll_views.json()] == ["ديسمبر"]

    reports_views = client.get("/api/v1/saved-views?kind=reports", headers=headers)
    assert reports_views.json() == []


def test_saved_views_validation_and_roles(client, db_session):
    headers = _headers(client, db_session, "sv-owner-2")
    cashier = _headers(client, db_session, "sv-cashier", role="cashier")

    bad_kind = client.post(
        "/api/v1/saved-views",
        json={"kind": "nope", "name": "x", "payload": {}},
        headers=headers,
    )
    assert bad_kind.status_code == 422, bad_kind.text

    blank_name = client.post(
        "/api/v1/saved-views",
        json={"kind": "reports", "name": "   ", "payload": {}},
        headers=headers,
    )
    assert blank_name.status_code == 422, blank_name.text

    denied = client.get("/api/v1/saved-views", headers=cashier)
    assert denied.status_code == 403, denied.text


def test_expense_views_are_available_to_cashiers_without_opening_reports(client, db_session):
    cashier = _headers(client, db_session, "sv-expenses-cashier", role="cashier")
    other = _headers(client, db_session, "sv-expenses-other", role="cashier")
    payload = {"status": "pending_audit", "range": "thisMonth", "sort": "-amount"}

    created = client.post(
        "/api/v1/saved-views",
        json={"kind": "expenses", "name": "معلقة الشهر", "payload": payload},
        headers=cashier,
    )
    assert created.status_code == 201, created.text
    view_id = created.json()["id"]
    assert created.json()["payload"] == payload

    listed = client.get("/api/v1/saved-views?kind=expenses", headers=cashier)
    assert listed.status_code == 200, listed.text
    assert [row["id"] for row in listed.json()] == [view_id]
    assert client.get("/api/v1/saved-views?kind=expenses", headers=other).json() == []

    foreign_delete = client.delete(f"/api/v1/saved-views/{view_id}", headers=other)
    assert foreign_delete.status_code == 404, foreign_delete.text

    reports_denied = client.get("/api/v1/saved-views?kind=reports", headers=cashier)
    assert reports_denied.status_code == 403, reports_denied.text

    deleted = client.delete(f"/api/v1/saved-views/{view_id}", headers=cashier)
    assert deleted.status_code == 204, deleted.text
    assert client.get("/api/v1/saved-views?kind=expenses", headers=cashier).json() == []


def test_frontdesk_kinds_follow_page_roles(client, db_session):
    cashier = _headers(client, db_session, "sv-frontdesk-cashier", role="cashier")
    barber = _headers(client, db_session, "sv-frontdesk-barber", role="barber")

    created = client.post(
        "/api/v1/saved-views",
        json={
            "kind": "invoices",
            "name": "غير مسوّاة اليوم",
            "payload": {"fromDate": "2026-12-06", "toDate": "2026-12-06"},
        },
        headers=cashier,
    )
    assert created.status_code == 201, created.text

    bookings = client.post(
        "/api/v1/saved-views",
        json={"kind": "bookings", "name": "متأخرة", "payload": {"quickFilter": "late"}},
        headers=barber,
    )
    assert bookings.status_code == 201, bookings.text

    # Barber may save schedule-side views but not invoice views.
    denied = client.get("/api/v1/saved-views?kind=invoices", headers=barber)
    assert denied.status_code == 403, denied.text

    listed = client.get("/api/v1/saved-views?kind=bookings", headers=barber)
    assert [row["name"] for row in listed.json()] == ["متأخرة"]


def test_attendance_views_are_per_user_and_management_only(client, db_session):
    owner = _headers(client, db_session, "sv-att-owner")
    other = _headers(client, db_session, "sv-att-other")
    cashier = _headers(client, db_session, "sv-att-cashier", role="cashier")
    payload = {
        "area": "records",
        "sub": "calendar",
        "startDate": "2026-12-01",
        "endDate": "2026-12-31",
        "searchTerm": "",
    }

    created = client.post(
        "/api/v1/saved-views",
        json={"kind": "attendance", "name": "مراجعة ديسمبر", "payload": payload},
        headers=owner,
    )
    assert created.status_code == 201, created.text
    assert created.json()["payload"] == payload

    mine = client.get("/api/v1/saved-views?kind=attendance", headers=owner)
    assert [row["name"] for row in mine.json()] == ["مراجعة ديسمبر"]
    assert client.get("/api/v1/saved-views?kind=attendance", headers=other).json() == []

    denied = client.get("/api/v1/saved-views?kind=attendance", headers=cashier)
    assert denied.status_code == 403, denied.text


def test_saved_views_reject_malformed_reports_payload(client, db_session):
    headers = _headers(client, db_session, "sv-malformed")

    def post(payload, name="x"):
        return client.post(
            "/api/v1/saved-views",
            json={"kind": "reports", "name": name, "payload": payload},
            headers=headers,
        )

    assert post({"tab": "hacked"}).status_code == 422
    assert post({"preset": "forever"}).status_code == 422
    assert post({"view": "cockpit"}).status_code == 422
    assert post({"range": {"from": "2026-12-10", "to": "2026-12-01"}}).status_code == 422
    assert post({"range": {"from": "10/12/2026", "to": "2026-12-01"}}).status_code == 422
    assert post({"range": "last-week"}).status_code == 422

    ok = post(
        {
            "preset": "month",
            "tab": "ledger",
            "view": "overview",
            "range": {"from": "2026-12-01", "to": "2026-12-07"},
        },
        name="valid",
    )
    assert ok.status_code == 201, ok.text


def test_saved_views_reject_malformed_payroll_oversized_and_updates(client, db_session):
    headers = _headers(client, db_session, "sv-malformed-2")

    bad_period = client.post(
        "/api/v1/saved-views",
        json={
            "kind": "payroll",
            "name": "x",
            "payload": {"period": {"month": 13, "year": 2026}},
        },
        headers=headers,
    )
    assert bad_period.status_code == 422

    bad_view = client.post(
        "/api/v1/saved-views",
        json={"kind": "payroll", "name": "x", "payload": {"view": "kanban"}},
        headers=headers,
    )
    assert bad_view.status_code == 422

    huge = client.post(
        "/api/v1/saved-views",
        json={"kind": "reports", "name": "x", "payload": {"blob": "x" * 9000}},
        headers=headers,
    )
    assert huge.status_code == 422

    created = client.post(
        "/api/v1/saved-views",
        json={"kind": "reports", "name": "upd", "payload": {"preset": "week"}},
        headers=headers,
    )
    assert created.status_code == 201, created.text
    view_id = created.json()["id"]

    bad_update = client.put(
        f"/api/v1/saved-views/{view_id}",
        json={"payload": {"tab": "nope"}},
        headers=headers,
    )
    assert bad_update.status_code == 422
    # The stored payload is untouched by the rejected update.
    listed = client.get("/api/v1/saved-views?kind=reports", headers=headers)
    assert listed.json()[0]["payload"] == {"preset": "week"}

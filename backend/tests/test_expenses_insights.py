"""Contract tests for the expense insight surfaces.

Covers:

* the per-expense history read (owner direct edits + approved edit requests)
  and the privacy boundary around internal notes
* the period analytics endpoint: one month at a time, plus quarter and year
  views with equal-elapsed-day comparisons and a month-by-month year table
* the column registry shared by the UI and the Excel/CSV/PDF exports
"""

import csv
from datetime import datetime
from io import BytesIO

import pytest
from openpyxl import load_workbook
from tests.helpers import auth_headers, make_user

from app.crud.core_business import create_cash_transaction


def _seed_cash(db_session, user_id, amount: float = 5000.0):
    create_cash_transaction(
        db_session,
        direction="in",
        amount=amount,
        transaction_type="opening_balance",
        user_id=user_id,
    )


def _create_as(client, headers, payload):
    resp = client.post("/api/v1/expenses", json=payload, headers=headers)
    assert resp.status_code == 201, resp.text
    return resp.json()


def test_expense_history_shows_owner_edit_and_strips_private_notes(client, db_session):
    owner = make_user(db_session, username="owner_history", password="Ownerpass1", role="owner")
    make_user(db_session, username="cashier_history", password="Cashier123", role="cashier")
    owner_headers = auth_headers(client, "owner_history", "Ownerpass1")
    cashier_headers = auth_headers(client, "cashier_history", "Cashier123")
    _seed_cash(db_session, owner.id)

    created = _create_as(
        client,
        owner_headers,
        {
            "title": "كهرباء",
            "amount": 200.0,
            "category": "أخرى",
            "internal_notes": "ملاحظة خاصة بالمالك",
        },
    )
    eid = created["id"]

    updated = client.put(
        f"/api/v1/expenses/{eid}",
        json={
            "title": "كهرباء المصنع",
            "amount": 250.0,
            "category": "أخرى",
            "internal_notes": "سر المالك الجديد",
            "reason": "تصحيح قيمة الفاتورة",
        },
        headers=owner_headers,
    )
    assert updated.status_code == 200, updated.text

    owner_history = client.get(f"/api/v1/expenses/{eid}/history", headers=owner_headers)
    assert owner_history.status_code == 200, owner_history.text
    body = owner_history.json()
    assert body["month_locked"] is False
    owner_events = [event for event in body["events"] if event["action"] == "expense_owner_updated"]
    assert len(owner_events) == 1
    details = owner_events[0]["details"]
    assert details["reason"] == "تصحيح قيمة الفاتورة"
    assert details["before"]["internal_notes"] == "ملاحظة خاصة بالمالك"
    assert details["after"]["internal_notes"] == "سر المالك الجديد"

    cashier_history = client.get(f"/api/v1/expenses/{eid}/history", headers=cashier_headers)
    assert cashier_history.status_code == 200, cashier_history.text
    cashier_event = next(
        event for event in cashier_history.json()["events"] if event["action"] == "expense_owner_updated"
    )
    assert "internal_notes" not in cashier_event["details"]["before"]
    assert "internal_notes" not in cashier_event["details"]["after"]
    assert "سر المالك" not in cashier_history.text

    missing = client.get("/api/v1/expenses/999999/history", headers=owner_headers)
    assert missing.status_code == 404


def test_expense_history_lists_the_edit_request_chain(client, db_session):
    owner = make_user(db_session, username="owner_chain", role="owner")
    make_user(db_session, username="manager_chain", role="manager")
    make_user(db_session, username="accountant_chain", role="accountant")
    owner_headers = auth_headers(client, username="owner_chain")
    manager_headers = auth_headers(client, username="manager_chain")
    accountant_headers = auth_headers(client, username="accountant_chain")
    _seed_cash(db_session, owner.id)

    created = _create_as(
        client, owner_headers, {"title": "مشتريات", "amount": 300.0, "category": "أخرى"}
    )
    requested = client.post(
        f"/api/v1/expenses/{created['id']}/edit-requests",
        json={"reason": "فاتورة أعلى", "requested_values": {"amount": 450.0}},
        headers=accountant_headers,
    )
    assert requested.status_code == 201, requested.text
    request_id = requested.json()["id"]
    assert client.post(
        f"/api/v1/expense-edit-requests/{request_id}/approve", json={}, headers=manager_headers
    ).status_code == 200
    assert client.post(
        f"/api/v1/expense-edit-requests/{request_id}/approve", json={}, headers=owner_headers
    ).status_code == 200

    history = client.get(f"/api/v1/expenses/{created['id']}/history", headers=owner_headers)
    assert history.status_code == 200, history.text
    requests = history.json()["requests"]
    assert len(requests) == 1
    assert requests[0]["status"] == "approved"
    assert requests[0]["requested_by_name"] == "accountant_chain"
    assert requests[0]["manager_reviewed_by_name"] == "manager_chain"
    assert requests[0]["approved_by_name"] == "owner_chain"
    assert requests[0]["old_values"]["amount"] == 300.0
    assert requests[0]["requested_values"]["amount"] == 450.0


def test_period_analytics_keeps_month_quarter_and_year_views_separate(
    client, db_session, monkeypatch
):
    owner = make_user(db_session, username="owner_periods", role="owner")
    headers = auth_headers(client, username="owner_periods")
    _seed_cash(db_session, owner.id, 10000.0)

    rows = [
        ("2026-06-10", 300.0),
        ("2026-05-10", 20.0),
        ("2026-04-05", 200.0),
        ("2026-01-10", 100.0),
        ("2025-06-10", 80.0),
        ("2025-03-01", 40.0),
    ]
    for day, amount in rows:
        _create_as(
            client,
            headers,
            {"title": "مصروف", "amount": amount, "category": "أخرى", "expense_date": day},
        )

    monkeypatch.setattr(
        "app.api.v1.endpoints.expenses.analytics.salon_now",
        lambda: datetime(2026, 6, 15, 12),
    )

    response = client.get(
        "/api/v1/expenses/analytics/period", params={"month": "2026-06"}, headers=headers
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["month"] == "2026-06"
    assert body["as_of"] == "2026-06-15"

    month_view = body["month_view"]
    assert month_view["kind"] == "month"
    assert month_view["key"] == "2026-06"
    assert month_view["current"]["amount"] == pytest.approx(300.0)
    assert month_view["previous"]["key"] == "2026-05"
    assert month_view["previous"]["amount"] == pytest.approx(20.0)
    assert month_view["year_ago"]["key"] == "2025-06"
    assert month_view["year_ago"]["amount"] == pytest.approx(80.0)
    assert month_view["previous"]["comparable_days"] == 15

    quarter_view = body["quarter_view"]
    assert quarter_view["key"] == "2026-Q2"
    assert quarter_view["current"]["amount"] == pytest.approx(520.0)
    assert quarter_view["previous"]["key"] == "2026-Q1"
    assert quarter_view["year_ago"]["key"] == "2025-Q2"

    year_view = body["year_view"]
    assert year_view["key"] == "2026"
    assert year_view["current"]["amount"] == pytest.approx(620.0)
    assert year_view["previous"]["key"] == "2025"
    assert len(year_view["months"]) == 12
    june = next(row for row in year_view["months"] if row["key"] == "2026-06")
    assert june["amount"] == pytest.approx(300.0)
    assert june["previous_year_amount"] == pytest.approx(80.0)
    future = next(row for row in year_view["months"] if row["key"] == "2026-12")
    assert future["future"] is True

    assert client.get(
        "/api/v1/expenses/analytics/period", params={"month": "bad"}, headers=headers
    ).status_code == 400


def test_expense_export_columns_are_selectable_and_shared(client, db_session):
    owner = make_user(db_session, username="owner_export", role="owner")
    headers = auth_headers(client, username="owner_export")
    _seed_cash(db_session, owner.id)
    _create_as(
        client,
        headers,
        {"title": "إيجار", "amount": 500.0, "category": "إيجار", "recipient_name": "المالك"},
    )

    registry = client.get("/api/v1/exports/expenses/columns", headers=headers)
    assert registry.status_code == 200, registry.text
    entries = registry.json()
    assert len(entries) == 22
    assert entries[0] == {"key": "expense_date", "label": "التاريخ"}

    excel = client.get(
        "/api/v1/exports/expenses/excel",
        params={"columns": "title,amount,status"},
        headers=headers,
    )
    assert excel.status_code == 200, excel.text
    workbook = load_workbook(BytesIO(excel.content), read_only=True)
    sheet = workbook.active
    assert [cell.value for cell in sheet[1]] == ["العنوان", "المبلغ", "الحالة"]
    data_row = next(sheet.iter_rows(min_row=2, values_only=True))
    assert data_row[0] == "إيجار"
    assert data_row[1] == 500.0
    assert data_row[2] == "approved"
    assert "بيانات التصدير" in workbook.sheetnames
    workbook.close()

    csv_file = client.get(
        "/api/v1/exports/expenses/csv", params={"columns": "title,amount"}, headers=headers
    )
    assert csv_file.status_code == 200, csv_file.text
    csv_rows = list(csv.reader(csv_file.content.decode("utf-8-sig").splitlines()))
    assert csv_rows[0] == ["العنوان", "المبلغ"]
    assert csv_rows[1][0] == "إيجار"

    unknown = client.get(
        "/api/v1/exports/expenses/excel", params={"columns": "title,nope"}, headers=headers
    )
    assert unknown.status_code == 400

    pdf = client.get(
        "/api/v1/exports/expenses/pdf", params={"columns": "title,amount"}, headers=headers
    )
    assert pdf.status_code == 200, pdf.text
    assert pdf.headers["content-type"] == "application/pdf"

    too_many = client.get(
        "/api/v1/exports/expenses/pdf",
        params={"columns": ",".join(entry["key"] for entry in entries[:9])},
        headers=headers,
    )
    assert too_many.status_code == 400

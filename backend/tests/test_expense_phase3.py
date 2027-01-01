"""Phase 3: category FK resolution, receipt text layer, budget alerts."""

import zlib

import pytest
from tests.helpers import auth_headers, make_user

from app.crud.core_business import create_cash_transaction
from app.services.receipt_text import extract_pdf_text


def _pdf_with_text(text: str, *, compress: bool = True) -> bytes:
    stream = f"BT /F1 24 Tf 100 700 Td ({text}) Tj ET".encode("latin-1")
    if compress:
        stream = zlib.compress(stream)
        dictionary = f"<< /Length {len(stream)} /Filter /FlateDecode >>"
    else:
        dictionary = f"<< /Length {len(stream)} >>"
    return (
        b"%PDF-1.4\n1 0 obj\n"
        + dictionary.encode()
        + b"\nstream\n"
        + stream
        + b"\nendstream\nendobj\n%%EOF"
    )


def _cashier(client, db_session, username="cashier_p3"):
    make_user(db_session, username=username, password="Cashierpass1", role="cashier")
    return auth_headers(client, username, "Cashierpass1")


def _catalog_id(client, headers, code):
    resp = client.get("/api/v1/expenses/categories", headers=headers)
    assert resp.status_code == 200, resp.text
    for row in resp.json():
        if row["code"] == code:
            return row["id"]
    raise AssertionError(f"code {code} missing from catalog")


def test_create_resolves_category_id(client, db_session):
    headers = _cashier(client, db_session)
    resp = client.post(
        "/api/v1/expenses",
        headers=headers,
        json={"title": "رواتب", "amount": 500.0, "category": "salaries"},
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["category_id"] == _catalog_id(client, headers, "salaries")
    assert "branch_id" not in body
    assert body["receipt_text"] is None


def test_custom_category_resolves_its_own_catalog_row(client, db_session):
    headers = _cashier(client, db_session, username="cashier_custom")
    resp = client.post(
        "/api/v1/expenses",
        headers=headers,
        json={"title": "هدية", "amount": 25.0, "category": "تصنيف خاص"},
    )
    assert resp.status_code == 201, resp.text
    assert resp.json()["category_id"] == _catalog_id(client, headers, "تصنيف خاص")


def test_update_re_resolves_category_id(client, db_session):
    make_user(db_session, username="owner_p3", password="Ownerpass1", role="owner")
    owner_headers = auth_headers(client, "owner_p3", "Ownerpass1")
    cashier_headers = _cashier(client, db_session, username="cashier_upd")

    created = client.post(
        "/api/v1/expenses",
        headers=cashier_headers,
        json={"title": "سجل", "amount": 300.0, "category": "salaries"},
    )
    assert created.status_code == 201, created.text
    expense_id = created.json()["id"]

    updated = client.put(
        f"/api/v1/expenses/{expense_id}",
        headers=owner_headers,
        json={
            "reason": "تصحيح التصنيف",
            "amount": 300.0,
            "category": "rent",
            "recipient_name": "المالك",
        },
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["category_id"] == _catalog_id(client, owner_headers, "rent")


def test_pdf_text_extraction_unit():
    assert "ACME SUPPLIES 123" in extract_pdf_text(_pdf_with_text("ACME SUPPLIES 123"))
    assert "Plain Text Co" in extract_pdf_text(
        _pdf_with_text("Plain Text Co", compress=False)
    )
    assert extract_pdf_text(b"not a pdf") is None


def test_receipt_text_flows_from_upload_to_expense(client, db_session, monkeypatch, tmp_path):
    headers = _cashier(client, db_session, username="cashier_pdf")
    upload_dir = tmp_path / "expenses"
    monkeypatch.setattr(
        "app.api.v1.endpoints.expenses.ledger.get_upload_path",
        lambda folder: upload_dir,
    )
    monkeypatch.setattr(
        "app.services.receipt_text.get_upload_path",
        lambda folder: upload_dir,
    )

    uploaded = client.post(
        "/api/v1/expenses/upload-invoice",
        headers=headers,
        files={
            "file": (
                "invoice.pdf",
                _pdf_with_text("ACME RECEIPT 987"),
                "application/pdf",
            )
        },
    )
    assert uploaded.status_code == 200, uploaded.text
    url = uploaded.json()["url"]

    created = client.post(
        "/api/v1/expenses",
        headers=headers,
        json={
            "title": "فاتورة مورد",
            "amount": 75.0,
            "category": "salaries",
            "invoice_image_url": url,
        },
    )
    assert created.status_code == 201, created.text
    assert "ACME RECEIPT 987" in (created.json()["receipt_text"] or "")


def test_budget_overrun_surfaces_on_both_boards(client, db_session):
    make_user(db_session, username="owner_bud", password="Ownerpass1", role="owner")
    headers = auth_headers(client, "owner_bud", "Ownerpass1")
    # Seed drawer money so the owner-created expense auto-approves.
    from app.models.user import User

    owner = db_session.query(User).filter(User.username == "owner_bud").one()
    create_cash_transaction(
        db_session,
        direction="in",
        amount=5000,
        transaction_type="opening_balance",
        user_id=owner.id,
    )

    budget = client.put(
        "/api/v1/expenses/budgets",
        headers=headers,
        json={"category": "salaries", "monthly_amount": 100},
    )
    assert budget.status_code == 200, budget.text

    created = client.post(
        "/api/v1/expenses",
        headers=headers,
        json={"title": "رواتب", "amount": 150.0, "category": "salaries"},
    )
    assert created.status_code == 201, created.text
    assert created.json()["status"] == "approved"

    board = client.get("/api/v1/reports/needs-attention", headers=headers)
    assert board.status_code == 200, board.text
    items = {item["key"]: item for item in board.json()["items"]}
    assert "budget_overrun" in items, items
    over = items["budget_overrun"]
    assert over["severity"] == "danger"
    assert over["total"] == pytest.approx(50.0)
    assert over["categories"][0]["code"] == "salaries"

    alerts = client.get("/api/v1/owner/alerts", headers=headers)
    assert alerts.status_code == 200, alerts.text
    keys = [a["key"] for a in alerts.json()["alerts"]]
    assert "budget-overrun-salaries" in keys

"""Server-side cashbox CSV export (Phase 3).

Covers: full filtered stream (not the old 500-row browser cap), the
X-Export-Count header, locale switching, formula-injection guarding, and
that the literal "export" segment is not swallowed by /transactions/{id}.
"""

import pytest

from tests.test_cashbox_insights import _seed_tx
from tests.helpers import auth_headers, make_user


@pytest.fixture()
def owner_headers(client, db_session):
    make_user(db_session, username="owner1", role="owner")
    return auth_headers(client, username="owner1")


def test_export_streams_all_matching_rows_with_count_header(client, db_session, owner_headers):
    for amount in (100, 200, 300):
        _seed_tx(db_session, "in", amount)
    _seed_tx(db_session, "out", 50, note='=SUM(A1:A9)')

    resp = client.get(
        "/api/v1/cashbox/transactions/export",
        params={"direction": "in", "locale": "en", "currency": "EGP"},
        headers=owner_headers,
    )
    assert resp.status_code == 200, resp.text
    assert resp.headers.get("x-export-count") == "3"
    assert "text/csv" in resp.headers.get("content-type", "")
    lines = resp.text.splitlines()
    assert lines[0].startswith("﻿Transaction no.")
    assert len(lines) == 4  # header + 3 inbound rows; the outbound is filtered out
    assert "EGP" in lines[1]


def test_export_formula_injection_is_neutralized(client, db_session, owner_headers):
    _seed_tx(db_session, "out", 50, note="=SUM(A1:A9)")
    resp = client.get(
        "/api/v1/cashbox/transactions/export",
        params={"locale": "ar"},
        headers=owner_headers,
    )
    assert resp.status_code == 200, resp.text
    assert "'=SUM(A1:A9)" in resp.text


def test_export_route_wins_over_transaction_id(client, db_session, owner_headers):
    _seed_tx(db_session, "in", 10)
    resp = client.get("/api/v1/cashbox/transactions/export", headers=owner_headers)
    assert resp.status_code == 200, resp.text
    # The single-transaction route still resolves numeric ids.
    tx_resp = client.get("/api/v1/cashbox/transactions/999999", headers=owner_headers)
    assert tx_resp.status_code == 404


def test_export_excel_workbook(client, db_session, owner_headers):
    from io import BytesIO

    from openpyxl import load_workbook

    _seed_tx(db_session, "in", 1250)
    _seed_tx(db_session, "out", 250)
    resp = client.get(
        "/api/v1/cashbox/transactions/export.xlsx",
        params={"locale": "en", "currency": "EGP"},
        headers=owner_headers,
    )
    assert resp.status_code == 200, resp.text
    assert resp.headers.get("x-export-count") == "2"
    assert "spreadsheetml" in resp.headers.get("content-type", "")
    workbook = load_workbook(BytesIO(resp.content), read_only=True)
    sheet = workbook.active
    rows = list(sheet.iter_rows(values_only=True))
    assert rows[0][0] == "Transaction no."
    assert len(rows) == 3
    amounts = sorted(float(row[4]) for row in rows[1:])
    assert amounts == [250.0, 1250.0]


def test_manual_create_no_longer_encodes_recipient_in_notes(client, db_session, owner_headers):
    """Phase 3: recipient/reference live in their columns only."""
    resp = client.post(
        "/api/v1/cashbox/transactions",
        json={
            "direction": "in",
            "amount": 75,
            "payment_method": "cash",
            "notes": "دفعة نقدية",
            "recipient_name": "أحمد",
            "reference_no": "REF-1",
        },
        headers=owner_headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["recipient_name"] == "أحمد"
    assert body["reference_no"] == "REF-1"
    assert body["notes"] == "دفعة نقدية"
    assert "المستفيد" not in (body["notes"] or "")

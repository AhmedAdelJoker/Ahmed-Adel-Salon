from tests.helpers import auth_headers, make_user


def test_list_invoices_requires_auth(client):
    resp = client.get("/api/v1/invoices")
    assert resp.status_code in (401, 403)


def test_list_invoices_empty(client, db_session):
    make_user(db_session)
    resp = client.get("/api/v1/invoices", headers=auth_headers(client))
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["items"] == []
    assert body["total"] == 0


def test_get_invoice_not_found(client, db_session):
    make_user(db_session)
    resp = client.get("/api/v1/invoices/999999", headers=auth_headers(client))
    assert resp.status_code == 404


def test_list_drafts_empty(client, db_session):
    make_user(db_session)
    resp = client.get("/api/v1/invoices/drafts", headers=auth_headers(client))
    assert resp.status_code == 200, resp.text
    assert resp.json() == []

def _seed_three_invoices(client, db_session):
    from tests.test_dashboard import _seed_customer, _seed_invoice

    make_user(db_session)
    customer = _seed_customer(db_session)
    invoices = [
        _seed_invoice(db_session, customer.customer_id, 100, "INV-TEST-1"),
        _seed_invoice(db_session, customer.customer_id, 200, "INV-TEST-2"),
        _seed_invoice(db_session, customer.customer_id, 300, "INV-TEST-3"),
    ]
    return invoices


def test_list_invoices_summary_covers_full_period_not_page(client, db_session):
    _seed_three_invoices(client, db_session)

    resp = client.get(
        "/api/v1/invoices",
        params={"limit": 1},
        headers=auth_headers(client),
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["total"] == 3
    assert len(body["items"]) == 1
    assert body["summary"] == {
        "count": 3,
        "total": "600.00",
        "average": "200.00",
        "closed": 0,
    }


def test_list_invoices_money_is_decimal_strings(client, db_session):
    """INV-14: JSON numbers are doubles in the browser, so invoice money is a
    decimal string at the API boundary and the UI sums integer cents."""
    _seed_three_invoices(client, db_session)

    body = client.get("/api/v1/invoices", headers=auth_headers(client)).json()
    row = body["items"][0]
    for field in (
        "subtotal_amount",
        "discount_amount",
        "tax_rate",
        "tax_amount",
        "total_amount",
        "refunded_amount",
        "net_paid_amount",
        "balance_due",
    ):
        assert isinstance(row[field], str), (field, row[field])
    assert isinstance(body["summary"]["total"], str)
    assert isinstance(body["summary"]["average"], str)


def test_list_invoices_summary_excludes_closed(client, db_session):
    invoices = _seed_three_invoices(client, db_session)
    invoices[0].is_voided = True
    db_session.commit()

    resp = client.get("/api/v1/invoices", headers=auth_headers(client))
    assert resp.status_code == 200, resp.text
    body = resp.json()
    # Voided invoices are not revenue: sales figures exclude them, the
    # cancelled count is reported separately, and the row still appears in
    # the listing (flagged), so the ledger stays complete.
    assert body["summary"] == {
        "count": 2,
        "total": "500.00",
        "average": "250.00",
        "closed": 1,
    }
    assert body["total"] == 3
    rows = {row["invoice_no"]: row for row in body["items"]}
    assert rows["INV-TEST-1"]["status"] == "voided"
    assert rows["INV-TEST-1"]["is_voided"] is True


def test_list_invoices_status_filter_uses_is_voided(client, db_session):
    invoices = _seed_three_invoices(client, db_session)
    invoices[0].is_voided = True
    db_session.commit()

    voided = client.get(
        "/api/v1/invoices",
        params={"status": "voided"},
        headers=auth_headers(client),
    )
    assert voided.status_code == 200, voided.text
    voided_body = voided.json()
    assert voided_body["total"] == 1
    assert voided_body["summary"]["closed"] == 1
    assert voided_body["items"][0]["status"] == "voided"
    assert voided_body["items"][0]["is_voided"] is True

    open_rows = client.get(
        "/api/v1/invoices",
        params={"status": "open"},
        headers=auth_headers(client),
    )
    assert open_rows.status_code == 200, open_rows.text
    assert open_rows.json()["total"] == 2
    assert all(row["status"] == "open" for row in open_rows.json()["items"])


def test_list_invoices_sorts_by_amount(client, db_session):
    _seed_three_invoices(client, db_session)

    asc = client.get(
        "/api/v1/invoices",
        params={"sort": "total_amount", "order": "asc"},
        headers=auth_headers(client),
    )
    assert asc.status_code == 200, asc.text
    assert [row["total_amount"] for row in asc.json()["items"]] == ["100.00", "200.00", "300.00"]

    desc = client.get(
        "/api/v1/invoices",
        params={"sort": "total_amount", "order": "desc"},
        headers=auth_headers(client),
    )
    assert desc.status_code == 200, desc.text
    assert [row["total_amount"] for row in desc.json()["items"]] == ["300.00", "200.00", "100.00"]
def test_list_invoices_rejects_invalid_and_reversed_dates(client, db_session):
    make_user(db_session)
    headers = auth_headers(client)

    bad_from = client.get(
        "/api/v1/invoices", params={"from_date": "garbage"}, headers=headers
    )
    assert bad_from.status_code == 422, bad_from.text

    bad_to = client.get(
        "/api/v1/invoices", params={"to_date": "2026-13-40"}, headers=headers
    )
    assert bad_to.status_code == 422, bad_to.text

    reversed_range = client.get(
        "/api/v1/invoices",
        params={"from_date": "2026-05-02", "to_date": "2026-05-01"},
        headers=headers,
    )
    assert reversed_range.status_code == 422, reversed_range.text

    valid = client.get(
        "/api/v1/invoices",
        params={"from_date": "2026-05-01", "to_date": "2026-05-02"},
        headers=headers,
    )
    assert valid.status_code == 200, valid.text


def test_list_invoices_payment_filter_escapes_like_wildcards(client, db_session):
    invoices = _seed_three_invoices(client, db_session)
    invoices[0].payment_method = "cash"
    invoices[1].payment_method = "card"
    invoices[2].payment_method = "wallet"
    db_session.commit()
    headers = auth_headers(client)

    # A bare "%" must match literally (no invoice method contains it), not
    # behave as "match everything".
    wildcard = client.get(
        "/api/v1/invoices", params={"payment_method": "%"}, headers=headers
    )
    assert wildcard.status_code == 200, wildcard.text
    assert wildcard.json()["total"] == 0

    exact = client.get(
        "/api/v1/invoices", params={"payment_method": "CASH"}, headers=headers
    )
    assert exact.status_code == 200, exact.text
    assert exact.json()["total"] == 1


def test_get_invoice_pdf_is_read_only(client, db_session, monkeypatch, tmp_path):
    from app.models.invoice import Invoice

    invoices = _seed_three_invoices(client, db_session)
    invoice = invoices[0]
    pdf_file = tmp_path / "invoice.pdf"
    pdf_file.write_bytes(b"%PDF-1.4 test")
    monkeypatch.setattr(
        "app.api.v1.endpoints.invoices.generate_invoice_pdf",
        lambda **kwargs: str(pdf_file),
    )

    resp = client.get(
        f"/api/v1/invoices/{invoice.id}/pdf", headers=auth_headers(client)
    )
    assert resp.status_code == 200, resp.text
    assert resp.headers["content-type"] == "application/pdf"

    # A GET must not persist the generated document reference.
    db_session.expire_all()
    stored = db_session.query(Invoice).filter(Invoice.id == invoice.id).one()
    assert stored.pdf_path is None


def test_delete_draft_audit_snapshot_uses_real_columns(client, db_session):
    import json

    from app.models.activity_log import ActivityLog

    make_user(db_session)
    headers = auth_headers(client)
    draft = client.post("/api/v1/invoices/drafts", headers=headers)
    assert draft.status_code == 200, draft.text
    draft_id = draft.json()["id"]

    deleted = client.delete(f"/api/v1/invoices/drafts/{draft_id}", headers=headers)
    assert deleted.status_code == 200, deleted.text

    log = (
        db_session.query(ActivityLog)
        .filter(
            ActivityLog.action == "delete_invoice_draft",
            ActivityLog.entity_id == draft_id,
        )
        .order_by(ActivityLog.id.desc())
        .first()
    )
    assert log is not None
    payload = json.loads(log.description.split(" [ip=")[0])
    snapshot = payload["deleted"]
    assert snapshot["invoice_no"].startswith("DRAFT-")
    assert snapshot["total_amount"] == "0.00"

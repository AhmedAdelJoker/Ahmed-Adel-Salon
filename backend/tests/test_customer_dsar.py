"""Manual DSAR tool for customers: export + erasure (owner/admin only).

Covers the contract documented in ``docs/security/PII_RETENTION.md``:

* export returns the customer's data and is audited without PII;
* erasure scrubs Customer PII, disables the public account, and keeps the
  invoice / payment rows (and their customer reference) intact;
* non-owner roles get 403;
* missing ``confirm`` or a bad reason is a 400, and a second erasure is 400;
* two erased customers can coexist on the phone placeholder (partial unique
  index on ``phone_norm`` is not tripped).
"""

from app.models.activity_log import ActivityLog
from app.models.customer import Customer
from app.models.invoice import Invoice
from app.models.invoice_payment import InvoicePayment
from app.models.member_account import MemberAccount
from app.services.customer_archive_service import PHONE_PLACEHOLDER
from app.services.customer_dsar_service import (
    ANONYMIZED_FIRST_NAME,
    DSAR_ERASE_ACTION,
    DSAR_EXPORT_ACTION,
)
from tests.helpers import auth_headers, make_user


def _owner(client, db_session, username="dsar_owner"):
    owner = make_user(db_session, username=username, role="owner")
    return owner, auth_headers(client, username=username)


def _customer(db_session, **overrides):
    data = dict(
        first_name="Nada",
        last_name="Sami",
        phone="01000000701",
        second_phone="01000000702",
        email="nada@example.com",
        notes="ملاحظة شخصية",
    )
    data.update(overrides)
    customer = Customer(**data)
    db_session.add(customer)
    db_session.commit()
    db_session.refresh(customer)
    return customer


def _invoice_with_payment(db_session, customer):
    invoice = Invoice(
        invoice_no=f"DSAR-{customer.customer_id}-1",
        customer_id=customer.customer_id,
        payment_method="cash",
        subtotal_amount=250,
        total_amount=250,
        customer_name_snapshot="Nada Sami",
    )
    db_session.add(invoice)
    db_session.commit()
    db_session.refresh(invoice)
    payment = InvoicePayment(
        invoice_id=invoice.id, payment_method="cash", amount=250
    )
    db_session.add(payment)
    db_session.commit()
    db_session.refresh(payment)
    return invoice, payment


def _member_account(db_session, customer):
    account = MemberAccount(
        customer_id=customer.customer_id, password_hash="not-a-real-hash"
    )
    db_session.add(account)
    db_session.commit()
    db_session.refresh(account)
    return account


def _latest_log(db_session, action, customer_id):
    return (
        db_session.query(ActivityLog)
        .filter(
            ActivityLog.action == action,
            ActivityLog.entity_type == "customer",
            ActivityLog.entity_id == customer_id,
        )
        .order_by(ActivityLog.id.desc())
        .first()
    )


# ---------------------------------------------------------------------------
# Export
# ---------------------------------------------------------------------------

def test_export_returns_customer_data_and_is_audited(client, db_session):
    owner, headers = _owner(client, db_session)
    customer = _customer(db_session)
    _invoice_with_payment(db_session, customer)
    _member_account(db_session, customer)
    cid = customer.customer_id

    resp = client.get(
        f"/api/v1/customers/{cid}/dsar/export",
        params={"reason": "طلب وصول موثق"},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()

    assert body["schema"] == "customer-dsar/v1"
    assert body["customer"]["customer_id"] == cid
    assert body["customer"]["phone"] == "01000000701"
    assert body["customer"]["email"] == "nada@example.com"
    assert body["customer"]["notes"] == "ملاحظة شخصية"
    assert body["member_account"]["is_active"] is True
    # No credential material in the export.
    assert "password_hash" not in body["member_account"]
    assert len(body["invoices"]) == 1
    assert body["invoices"][0]["invoice_no"] == f"DSAR-{cid}-1"
    assert body["invoices"][0]["payments"][0]["amount"] == "250.00"
    assert body["counts"]["invoices"] == 1

    log = _latest_log(db_session, DSAR_EXPORT_ACTION, cid)
    assert log is not None
    assert log.user_id == owner.id
    assert "طلب وصول موثق" in (log.description or "")
    for pii in ("Nada", "Sami", "01000000701", "nada@example.com"):
        assert pii not in (log.description or ""), log.description


def test_export_is_owner_only(client, db_session):
    make_user(db_session, username="dsar_manager", role="manager")
    headers = auth_headers(client, username="dsar_manager")
    customer = _customer(db_session)

    resp = client.get(
        f"/api/v1/customers/{customer.customer_id}/dsar/export", headers=headers
    )
    assert resp.status_code == 403, resp.text


def test_export_unknown_customer_is_404(client, db_session):
    _, headers = _owner(client, db_session)
    resp = client.get("/api/v1/customers/999999/dsar/export", headers=headers)
    assert resp.status_code == 404


# ---------------------------------------------------------------------------
# Erasure
# ---------------------------------------------------------------------------

def test_erase_scrubs_pii_and_keeps_financial_records(client, db_session):
    owner, headers = _owner(client, db_session)
    customer = _customer(db_session)
    cid = customer.customer_id
    invoice, payment = _invoice_with_payment(db_session, customer)
    account = _member_account(db_session, customer)

    resp = client.post(
        f"/api/v1/customers/{cid}/dsar/erase",
        json={"confirm": True, "reason": "طلب إلغاء البيانات"},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["anonymized"] is True
    assert resp.json()["member_account_disabled"] is True

    db_session.refresh(customer)
    assert customer.first_name == ANONYMIZED_FIRST_NAME
    assert customer.phone == PHONE_PLACEHOLDER
    assert customer.phone_norm == PHONE_PLACEHOLDER
    assert customer.second_phone is None
    assert customer.email is None
    assert customer.notes is None

    db_session.refresh(account)
    assert account.is_active is False
    assert account.token_version == 1

    # Financial records survive, still pointing at the same customer id.
    kept_invoice = db_session.get(Invoice, invoice.id)
    assert kept_invoice is not None
    assert kept_invoice.customer_id == cid
    kept_payment = db_session.get(InvoicePayment, payment.id)
    assert kept_payment is not None
    assert kept_payment.invoice_id == invoice.id

    log = _latest_log(db_session, DSAR_ERASE_ACTION, cid)
    assert log is not None
    assert log.user_id == owner.id
    assert "طلب إلغاء البيانات" in (log.description or "")
    for pii in ("Nada", "Sami", "01000000701", "nada@example.com"):
        assert pii not in (log.description or ""), log.description


def test_erase_is_owner_only(client, db_session):
    make_user(db_session, username="dsar_manager2", role="manager")
    headers = auth_headers(client, username="dsar_manager2")
    customer = _customer(db_session)

    resp = client.post(
        f"/api/v1/customers/{customer.customer_id}/dsar/erase",
        json={"confirm": True, "reason": "طلب إلغاء البيانات"},
        headers=headers,
    )
    assert resp.status_code == 403, resp.text
    db_session.refresh(customer)
    assert customer.first_name == "Nada"


def test_erase_requires_confirm(client, db_session):
    _, headers = _owner(client, db_session)
    customer = _customer(db_session)

    missing = client.post(
        f"/api/v1/customers/{customer.customer_id}/dsar/erase",
        json={"reason": "طلب إلغاء البيانات"},
        headers=headers,
    )
    assert missing.status_code == 400, missing.text

    false_confirm = client.post(
        f"/api/v1/customers/{customer.customer_id}/dsar/erase",
        json={"confirm": False, "reason": "طلب إلغاء البيانات"},
        headers=headers,
    )
    assert false_confirm.status_code == 400, false_confirm.text

    db_session.refresh(customer)
    assert customer.first_name == "Nada"


def test_erase_requires_a_documented_reason(client, db_session):
    _, headers = _owner(client, db_session)
    customer = _customer(db_session)

    for reason in ("", "ab", "x" * 501):
        resp = client.post(
            f"/api/v1/customers/{customer.customer_id}/dsar/erase",
            json={"confirm": True, "reason": reason},
            headers=headers,
        )
        assert resp.status_code == 400, (reason, resp.text)

    db_session.refresh(customer)
    assert customer.first_name == "Nada"


def test_second_erase_is_rejected(client, db_session):
    _, headers = _owner(client, db_session)
    customer = _customer(db_session)
    url = f"/api/v1/customers/{customer.customer_id}/dsar/erase"
    body = {"confirm": True, "reason": "طلب إلغاء البيانات"}

    first = client.post(url, json=body, headers=headers)
    assert first.status_code == 200, first.text

    second = client.post(url, json=body, headers=headers)
    assert second.status_code == 400, second.text
    assert "مسبقًا" in second.json()["detail"]


def test_two_erased_customers_share_the_phone_placeholder(client, db_session):
    """The partial unique index exempts '0000000000', so erasure never 409s."""
    _, headers = _owner(client, db_session)
    first = _customer(db_session, phone="01000000711")
    second = _customer(db_session, phone="01000000712")

    for customer in (first, second):
        resp = client.post(
            f"/api/v1/customers/{customer.customer_id}/dsar/erase",
            json={"confirm": True, "reason": "طلب إلغاء البيانات"},
            headers=headers,
        )
        assert resp.status_code == 200, resp.text

    db_session.refresh(first)
    db_session.refresh(second)
    assert first.phone == second.phone == PHONE_PLACEHOLDER
    assert first.phone_norm == second.phone_norm == PHONE_PLACEHOLDER

"""Manager approval tokens and canonical payment methods.

The token replaces manager passwords inside invoice/shift payloads: it is
purpose-bound, requester-bound, short-lived and single-use. Payment
spellings from every edge (till, rails, legacy rows) collapse to one
canonical instrument before they reach an invoice or a cashbox vault.
"""

import pytest
from fastapi import HTTPException

from app.core.pos import (
    normalize_invoice_payment_method,
    normalize_payment_instrument,
    normalize_payment_method,
)
from app.schemas.invoice import InvoiceManualCreate
from app.services.manager_approval_service import (
    consume_manager_approval,
    issue_manager_approval,
)
from tests.helpers import auth_headers, make_user


def _seed_actors(db_session):
    cashier = make_user(db_session, username="cashier_tok", role="cashier")
    other_cashier = make_user(db_session, username="cashier_tok2", role="cashier")
    manager = make_user(
        db_session, username="manager_tok", password="Manager123", role="manager"
    )
    return cashier, other_cashier, manager


def test_issue_rejects_wrong_password(client, db_session):
    cashier, _, _manager = _seed_actors(db_session)
    headers = auth_headers(client, username="cashier_tok")

    resp = client.post(
        "/api/v1/auth/manager-approval",
        json={
            "username": "manager_tok",
            "password": "WrongPass1",
            "purpose": "invoice_create",
        },
        headers=headers,
    )

    assert resp.status_code == 401, resp.text
    assert "approval_token" not in resp.text


def test_issued_token_response_carries_no_password(client, db_session):
    _cashier, _, _manager = _seed_actors(db_session)
    headers = auth_headers(client, username="cashier_tok")

    resp = client.post(
        "/api/v1/auth/manager-approval",
        json={
            "username": "manager_tok",
            "password": "Manager123",
            "purpose": "shift_close",
        },
        headers=headers,
    )

    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["token_type"] == "manager_approval"
    assert body["purpose"] == "shift_close"
    assert body["expires_in_seconds"] == 300
    assert body["approver"]["username"] == "manager_tok"
    assert "password" not in resp.text.lower()


def test_token_is_bound_to_requester_and_purpose_and_single_use(db_session):
    cashier, other_cashier, manager = _seed_actors(db_session)
    issued = issue_manager_approval(
        db_session,
        request=None,
        current_user=cashier,
        username="manager_tok",
        password="Manager123",
        purpose="invoice_create",
    )
    token = issued["approval_token"]

    # Another cashier cannot spend it.
    with pytest.raises(HTTPException) as wrong_requester:
        consume_manager_approval(
            db_session,
            token,
            purpose="invoice_create",
            requester_id=other_cashier.id,
        )
    assert wrong_requester.value.status_code == 403

    # The right cashier cannot spend it on the wrong purpose.
    with pytest.raises(HTTPException) as wrong_purpose:
        consume_manager_approval(
            db_session,
            token,
            purpose="shift_close",
            requester_id=cashier.id,
        )
    assert wrong_purpose.value.status_code == 403
    db_session.rollback()

    approver = consume_manager_approval(
        db_session,
        token,
        purpose="invoice_create",
        requester_id=cashier.id,
    )
    assert approver.id == manager.id
    db_session.commit()

    # And it cannot be spent twice.
    with pytest.raises(HTTPException) as reused:
        consume_manager_approval(
            db_session,
            token,
            purpose="invoice_create",
            requester_id=cashier.id,
        )
    assert reused.value.status_code == 403


def test_token_binding_pins_it_to_one_operation(db_session):
    """A token approved for one sale cannot authorise another."""
    cashier, _other_cashier, manager = _seed_actors(db_session)
    issued = issue_manager_approval(
        db_session,
        request=None,
        current_user=cashier,
        username="manager_tok",
        password="Manager123",
        purpose="invoice_create",
        binding="sale-key-1",
    )
    token = issued["approval_token"]

    with pytest.raises(HTTPException) as wrong_sale:
        consume_manager_approval(
            db_session,
            token,
            purpose="invoice_create",
            requester_id=cashier.id,
            binding="sale-key-2",
        )
    assert wrong_sale.value.status_code == 403
    db_session.rollback()

    approver = consume_manager_approval(
        db_session,
        token,
        purpose="invoice_create",
        requester_id=cashier.id,
        binding="sale-key-1",
    )
    assert approver.id == manager.id


def test_payment_method_aliases_collapse_to_canonical_instruments():
    assert normalize_payment_instrument("CASH").value == "cash"
    assert normalize_payment_instrument("bank_card").value == "card"
    assert normalize_payment_instrument("mada").value == "card"
    assert normalize_payment_instrument("vodafone_cash").value == "wallet"
    assert normalize_payment_instrument("instapay").value == "bank_transfer"
    assert normalize_payment_instrument("transfer").value == "bank_transfer"

    assert normalize_invoice_payment_method("SPLIT") == "split"
    assert normalize_invoice_payment_method("Bank_Card") == "card"
    with pytest.raises(ValueError):
        normalize_payment_instrument("split")
    with pytest.raises(ValueError):
        normalize_payment_instrument("bitcoin")

    # Settlement vocabulary is unchanged for rail-based reports.
    assert normalize_payment_method("card") == "bank_card"
    assert normalize_payment_method("wallet") == "vodafone_cash"
    assert normalize_payment_method("bank_transfer") == "instapay"


def test_invoice_schema_canonicalizes_method_and_split_legs():
    payload = InvoiceManualCreate.model_validate(
        {
            "payment_method": "VODAFONE_CASH",
            "items": [{"item_type": "service", "service_id": 1}],
        }
    )
    assert payload.payment_method == "wallet"

    split = InvoiceManualCreate.model_validate(
        {
            "payment_method": "split",
            "split_payments": [
                {"payment_method": "bank_card", "amount": "10"},
                {"payment_method": "INSTAPAY", "amount": "5"},
            ],
            "items": [{"item_type": "service", "service_id": 1}],
        }
    )
    assert split.payment_method == "split"
    assert [leg.payment_method for leg in split.split_payments] == [
        "card",
        "bank_transfer",
    ]

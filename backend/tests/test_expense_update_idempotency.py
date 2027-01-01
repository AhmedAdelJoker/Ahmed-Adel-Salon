"""Idempotency for owner/admin direct edits (PUT /api/v1/expenses/{id}).

Create already carries `idempotency_key` (scoped by the DB unique constraint
`(created_by_user_id, idempotency_key)`). A retried direct edit used to write a
second `expense_owner_updated` audit row and void/re-book the cash movement on
every retry. The completed edit's atomic audit row is now the completed-response
store: the key + a normalized payload fingerprint live in its JSON description,
so a same-key replay returns 200 without a second audit or cash swap, and a
conflicting payload with the same key returns 409 (attendance convention).
"""

import json
from datetime import datetime, timezone
from decimal import Decimal

from app.core.clock import salon_now
from app.crud.core_business import create_cash_transaction
from app.models.activity_log import ActivityLog
from app.models.cash_transaction import CashTransaction
from app.models.expense import Expense
from app.models.month_closure import MonthClosure
from tests.helpers import auth_headers, make_user

REASON = "تصحيح مباشر موثق"
KEY = "upd-key-1"


def _owner(client, db_session, username="idem-owner"):
    user = make_user(db_session, username=username, password="Ownerpass1", role="owner")
    headers = auth_headers(client, username=username, password="Ownerpass1")
    create_cash_transaction(
        db_session, direction="in", amount=10000.0,
        transaction_type="opening_balance", user_id=user.id,
    )
    return user, headers


def _seed_expense(client, headers):
    resp = client.post(
        "/api/v1/expenses",
        json={"title": "أدوات", "amount": 90.0, "category": "إنترنت"},
        headers=headers,
    )
    assert resp.status_code == 201, resp.text
    return resp.json()["id"]


def _edit_payload(**overrides):
    payload = {
        "title": "changed",
        "amount": 900.0,
        "category": "إنترنت",
        "reason": REASON,
        "idempotency_key": KEY,
    }
    payload.update(overrides)
    return payload


def _update_audits(db_session, eid):
    return (
        db_session.query(ActivityLog)
        .filter_by(action="expense_owner_updated", entity_type="expense", entity_id=eid)
        .order_by(ActivityLog.id)
        .all()
    )


def _cash_moves(db_session, eid):
    return (
        db_session.query(CashTransaction)
        .filter(CashTransaction.reference_type == "expense", CashTransaction.reference_id == eid)
        .order_by(CashTransaction.id)
        .all()
    )


def _details(row):
    return json.loads(row.description.split(" [", 1)[0])


def test_owner_put_with_idempotency_key_applies_once_and_audits_once(client, db_session):
    _, headers = _owner(client, db_session)
    eid = _seed_expense(client, headers)
    original_move_ids = {m.id for m in _cash_moves(db_session, eid)}
    assert len(original_move_ids) == 1

    resp = client.put(f"/api/v1/expenses/{eid}", json=_edit_payload(), headers=headers)
    assert resp.status_code == 200, resp.text
    assert float(resp.json()["amount"]) == 900.0

    db_session.expire_all()
    audits = _update_audits(db_session, eid)
    assert len(audits) == 1
    details = _details(audits[0])
    assert details["idempotency_key"] == KEY
    assert len(details["request_fingerprint"]) == 64
    assert details["reason"] == REASON
    assert details["before"]["amount"] == 90.0
    assert details["after"]["amount"] == 900.0

    moves = _cash_moves(db_session, eid)
    assert len(moves) == 2
    assert next(m for m in moves if m.id in original_move_ids).is_voided
    live = [m for m in moves if not m.is_voided]
    assert len(live) == 1
    assert float(live[0].amount) == 900.0

    # The update key must NEVER land in Expense.idempotency_key (create-scoped).
    assert db_session.query(Expense).filter(Expense.id == eid).one().idempotency_key is None


def test_owner_put_replay_same_key_returns_200_without_second_audit_or_cash_swap(client, db_session):
    _, headers = _owner(client, db_session)
    eid = _seed_expense(client, headers)
    first = client.put(f"/api/v1/expenses/{eid}", json=_edit_payload(), headers=headers)
    assert first.status_code == 200, first.text

    db_session.expire_all()
    audit_ids = [a.id for a in _update_audits(db_session, eid)]
    move_ids = [m.id for m in _cash_moves(db_session, eid)]

    # An exact retry and a normalization-equivalent retry (900 vs "900.00",
    # padded reason) both replay without touching the ledger or the audit.
    for payload in (
        _edit_payload(),
        _edit_payload(amount="900.00", reason=f"  {REASON}  "),
    ):
        replay = client.put(f"/api/v1/expenses/{eid}", json=payload, headers=headers)
        assert replay.status_code == 200, replay.text
        assert replay.json()["id"] == eid
        assert float(replay.json()["amount"]) == 900.0

    db_session.expire_all()
    assert [a.id for a in _update_audits(db_session, eid)] == audit_ids
    assert [m.id for m in _cash_moves(db_session, eid)] == move_ids


def test_owner_put_same_key_with_different_payload_returns_409(client, db_session):
    _, headers = _owner(client, db_session)
    eid = _seed_expense(client, headers)
    first = client.put(f"/api/v1/expenses/{eid}", json=_edit_payload(), headers=headers)
    assert first.status_code == 200, first.text

    db_session.expire_all()
    audit_ids = [a.id for a in _update_audits(db_session, eid)]
    move_ids = [m.id for m in _cash_moves(db_session, eid)]

    for payload in (_edit_payload(amount=1000.0), _edit_payload(reason="سبب مختلف تماماً")):
        conflict = client.put(f"/api/v1/expenses/{eid}", json=payload, headers=headers)
        assert conflict.status_code == 409, conflict.text
        assert "مفتاح عدم التكرار" in conflict.json()["detail"]

    db_session.expire_all()
    assert [a.id for a in _update_audits(db_session, eid)] == audit_ids
    assert [m.id for m in _cash_moves(db_session, eid)] == move_ids
    assert float(db_session.query(Expense).filter(Expense.id == eid).one().amount) == 900.0


def test_owner_put_idempotency_key_is_actor_and_create_scoped(client, db_session):
    _, owner_headers = _owner(client, db_session, "idem-owner-2")
    eid = _seed_expense(client, owner_headers)
    assert client.put(f"/api/v1/expenses/{eid}", json=_edit_payload(), headers=owner_headers).status_code == 200

    # The same key is still free in the create namespace.
    created = client.post(
        "/api/v1/expenses",
        json={"title": "مصروف جديد", "amount": 50.0, "category": "إنترنت", "idempotency_key": KEY},
        headers=owner_headers,
    )
    assert created.status_code == 201, created.text
    assert created.json()["id"] != eid

    # A different actor using the same key on the same expense applies their own
    # edit (the audit store is scoped to the actor, not global).
    admin = make_user(db_session, username="idem-admin-2", password="Ownerpass1", role="admin")
    admin_headers = auth_headers(client, username="idem-admin-2", password="Ownerpass1")
    other = client.put(
        f"/api/v1/expenses/{eid}",
        json=_edit_payload(amount=950.0),
        headers=admin_headers,
    )
    assert other.status_code == 200, other.text
    assert float(other.json()["amount"]) == 950.0

    db_session.expire_all()
    assert len(_update_audits(db_session, eid)) == 2
    assert db_session.query(Expense).filter(Expense.id == eid).one().idempotency_key is None


def test_owner_put_replay_succeeds_after_month_closure(client, db_session):
    _, headers = _owner(client, db_session, "idem-owner-3")
    eid = _seed_expense(client, headers)
    assert client.put(f"/api/v1/expenses/{eid}", json=_edit_payload(), headers=headers).status_code == 200

    today = salon_now().date()
    db_session.add(
        MonthClosure(
            year=today.year, month=today.month, closed_at=datetime.now(timezone.utc),
            invoice_count=0, total_amount=Decimal("0"),
        )
    )
    db_session.commit()

    db_session.expire_all()
    audit_ids = [a.id for a in _update_audits(db_session, eid)]
    # The replay guard precedes ensure_month_open, so a retry of an already
    # committed edit still returns 200 even after the month was sealed.
    replay = client.put(f"/api/v1/expenses/{eid}", json=_edit_payload(), headers=headers)
    assert replay.status_code == 200, replay.text
    db_session.expire_all()
    assert [a.id for a in _update_audits(db_session, eid)] == audit_ids

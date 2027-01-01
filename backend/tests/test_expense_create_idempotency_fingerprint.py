"""Create idempotency bound to the request intent (no duplicate or silent mismatch).

Before this fix, `POST /api/v1/expenses` replayed any request carrying the same
`(creator, idempotency_key)` — even if the amount, title or date differed —
returning the original expense silently. The `expense_created` atomic audit row
now stores a normalized request fingerprint, so a same-key replay with the same
intent still returns 201 while a conflicting intent returns 409 (matching the
update-idempotency convention). Legacy audit rows without a fingerprint keep
replaying for backward compatibility.
"""

import json
from datetime import datetime, timedelta, timezone

from app.crud.core_business import create_cash_transaction
from app.models.activity_log import ActivityLog
from app.models.expense import Expense
from tests.helpers import auth_headers, make_user

KEY = "create-key-1"


def _owner(client, db_session):
    user = make_user(db_session, username="fp-owner", password="Ownerpass1", role="owner")
    create_cash_transaction(
        db_session, direction="in", amount=50000.0,
        transaction_type="opening_balance", user_id=user.id,
    )
    return auth_headers(client, username="fp-owner", password="Ownerpass1")


def _payload(**overrides):
    payload = {
        "title": "أدوات صالون",
        "amount": 250.0,
        "category": "أخرى",
        "description": "شراء مستلزمات",
        "payment_method": "cash",
        "expense_date": "2026-12-15T00:30:00-05:00",
        "idempotency_key": KEY,
    }
    payload.update(overrides)
    return payload


def _create_audits(db_session, eid):
    return (
        db_session.query(ActivityLog)
        .filter_by(action="expense_created", entity_type="expense", entity_id=eid)
        .order_by(ActivityLog.id)
        .all()
    )


def test_create_fingerprint_is_recorded_in_audit(client, db_session):
    headers = _owner(client, db_session)
    resp = client.post("/api/v1/expenses", json=_payload(), headers=headers)
    assert resp.status_code == 201, resp.text
    eid = resp.json()["id"]

    db_session.expire_all()
    audits = _create_audits(db_session, eid)
    assert len(audits) == 1
    details = json.loads(audits[0].description.split(" [", 1)[0])
    assert details["idempotency_key"] == KEY
    assert len(details["request_fingerprint"]) == 64
    assert db_session.query(Expense).filter(Expense.id == eid).one().idempotency_key == KEY


def test_create_replay_same_key_same_intent_returns_original(client, db_session):
    headers = _owner(client, db_session)
    first = client.post("/api/v1/expenses", json=_payload(), headers=headers)
    assert first.status_code == 201, first.text
    eid = first.json()["id"]

    db_session.expire_all()
    audit_ids = [a.id for a in _create_audits(db_session, eid)]
    expense_ids = [e.id for e in db_session.query(Expense).all()]

    # Equivalent representations: "250.00" vs 250.0, padded title, same instant
    # expressed in UTC instead of UTC-5.
    equivalent = _payload(
        amount="250.00",
        title="  أدوات صالون  ",
        expense_date="2026-12-15T05:30:00+00:00",
    )
    replay = client.post("/api/v1/expenses", json=equivalent, headers=headers)
    assert replay.status_code == 201, replay.text
    assert replay.json()["id"] == eid

    db_session.expire_all()
    assert [a.id for a in _create_audits(db_session, eid)] == audit_ids
    assert [e.id for e in db_session.query(Expense).all()] == expense_ids


def test_create_same_key_different_payload_returns_409(client, db_session):
    headers = _owner(client, db_session)
    first = client.post("/api/v1/expenses", json=_payload(), headers=headers)
    assert first.status_code == 201, first.text
    eid = first.json()["id"]

    db_session.expire_all()
    audit_ids = [a.id for a in _create_audits(db_session, eid)]
    expense_ids = [e.id for e in db_session.query(Expense).all()]

    for changed in (_payload(amount=900.0), _payload(title="مختلف تماماً"), _payload(expense_date="2026-12-16T00:30:00-05:00")):
        conflict = client.post("/api/v1/expenses", json=changed, headers=headers)
        assert conflict.status_code == 409, conflict.text
        assert "مفتاح عدم التكرار" in conflict.json()["detail"]

    db_session.expire_all()
    assert [a.id for a in _create_audits(db_session, eid)] == audit_ids
    assert [e.id for e in db_session.query(Expense).all()] == expense_ids
    assert float(db_session.query(Expense).filter(Expense.id == eid).one().amount) == 250.0


def test_create_legacy_audit_without_fingerprint_still_replays(client, db_session):
    headers = _owner(client, db_session)
    first = client.post("/api/v1/expenses", json=_payload(), headers=headers)
    assert first.status_code == 201, first.text
    eid = first.json()["id"]

    # Simulate a pre-fix audit row: key present, fingerprint absent.
    audit = _create_audits(db_session, eid)[0]
    details = json.loads(audit.description.split(" [", 1)[0])
    details.pop("request_fingerprint")
    audit.description = json.dumps(details, ensure_ascii=False)
    db_session.commit()

    replay = client.post("/api/v1/expenses", json=_payload(amount=900.0), headers=headers)
    assert replay.status_code == 201, replay.text
    assert replay.json()["id"] == eid

"""Idempotency for payroll payment endpoints, stored in the atomic audit row.

Double payment is already prevented by `_pay_record`'s atomic status claim and
the cashbox's unique live reference. This module adds replay semantics: a
client-generated `idempotency_key` binds a completed payment to its intent and
serialized response inside the existing `ActivityLog` row (no DB migration).
A retry with the same key and intent returns 200 with the original response;
a different intent under the same key returns 409; keyless requests are
completely unaffected.
"""

from __future__ import annotations

import hashlib
import json
from typing import Any

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.models.activity_log import ActivityLog

PAY_ACTIONS = ("pay_payroll", "pay_payroll_bulk", "pay_salary_discharge")
CONFLICT_DETAIL = "مفتاح عدم التكرار مستخدم بطلب مختلف"
MAX_KEY_LENGTH = 128


def normalize_key(value: str | None) -> str | None:
    """Strip/blank-to-None, capped to MAX_KEY_LENGTH."""
    if not value:
        return None
    cleaned = str(value).strip()
    return cleaned[:MAX_KEY_LENGTH] or None


def parse_audit_description(description: str | None) -> Any:
    """Audit rows hold JSON plus an `[ip=… | ua=…]` suffix; recover the JSON."""
    if not description:
        return None
    raw = str(description)
    marker = raw.rfind(" [")
    if marker != -1 and raw.rstrip().endswith("]"):
        raw = raw[:marker]
    try:
        return json.loads(raw)
    except (TypeError, ValueError):
        return raw


def fingerprint(action: str, intent: dict[str, Any]) -> str:
    """Stable SHA-256 of the canonical payment intent (action + target + money)."""
    canonical = {"action": action, **intent}
    return hashlib.sha256(
        json.dumps(canonical, sort_keys=True, ensure_ascii=False, default=str).encode("utf-8")
    ).hexdigest()


def find_replay(
    db: Session,
    *,
    user_id: int,
    key: str,
    action: str,
    fp: str,
) -> dict[str, Any]:
    """Return the stored response for a matching key, or raise 409 on conflict.

    Scans ALL PAY_ACTIONS for this actor so a key bound to one endpoint cannot
    be replayed against another to trigger a second payout. Legacy audit rows
    without `request_fingerprint` still replay (backward compatible).
    """
    rows = (
        db.query(ActivityLog)
        .filter(ActivityLog.user_id == user_id, ActivityLog.action.in_(PAY_ACTIONS))
        .order_by(ActivityLog.id.desc())
        .all()
    )
    for row in rows:
        details = parse_audit_description(row.description)
        if not isinstance(details, dict) or details.get("idempotency_key") != key:
            continue
        previous = details.get("request_fingerprint")
        if row.action != action or (previous and previous != fp):
            raise HTTPException(status_code=409, detail=CONFLICT_DETAIL)
        response = details.get("response")
        if isinstance(response, dict):
            return response
    return None


def try_replay_after_failure(
    db: Session,
    *,
    user_id: int,
    key: str | None,
    action: str,
    fp: str | None,
) -> dict[str, Any] | None:
    """After rollback on an 'already paid' failure, replay the winning request."""
    if not key or not fp:
        return None
    db.rollback()
    return find_replay(db, user_id=user_id, key=key, action=action, fp=fp)


def audit_fields(
    *,
    key: str | None,
    fp: str | None,
    response: dict[str, Any] | None,
) -> dict[str, Any]:
    """Extra JSON fields for the completed-payment audit (empty when keyless)."""
    if not key:
        return {}
    return {
        "idempotency_key": key,
        "request_fingerprint": fp,
        "response": response,
    }

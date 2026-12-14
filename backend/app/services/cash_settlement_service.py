"""Drawer settlement domain logic, extracted from the pos_shifts endpoint.

Owns the money-writing half of settlement: recording a count (with its
balancing correction), reopening a settlement (voiding that correction),
deriving the current settle/approve cycle from the append-only audit
events, and the guard that keeps settled shifts immutable.
"""

import json
from datetime import datetime
from decimal import Decimal

from sqlalchemy.orm import Session

from app.core.clock import coerce_naive, utc_now_naive
from app.models.cash_settlement_audit import CashSettlementAudit
from app.models.cash_transaction import CashTransaction
from app.models.expense import Expense
from app.models.pos_shift import PosShift
from app.models.user import User
from app.schemas.cash_settlement import (
    CashSettlementAuditRead,
    CashSettlementDenomination,
    CashSettlementExpense,
)
from app.services.activity_log_service import log_activity


def person_name(user: User | None) -> str | None:
    if user is None:
        return None
    return user.full_name or user.username


def settlement_audit_read(audit: CashSettlementAudit) -> CashSettlementAuditRead:
    actor = audit.created_by
    return CashSettlementAuditRead(
        action=audit.action,
        expected_closing_cash=audit.expected_closing_cash,
        actual_closing_cash=audit.actual_closing_cash,
        variance=audit.variance,
        variance_reason=audit.variance_reason,
        note=audit.note,
        correction_transaction_id=audit.correction_transaction_id,
        created_at=audit.created_at,
        created_by_user_id=audit.created_by_user_id,
        created_by_name=actor.full_name if actor else None,
        created_by_username=actor.username if actor else None,
    )


def denomination_reads(value: str | None) -> list[CashSettlementDenomination]:
    if not value:
        return []
    try:
        counts = json.loads(value)
    except (TypeError, json.JSONDecodeError):
        return []
    if not isinstance(counts, dict):
        return []

    rows: list[CashSettlementDenomination] = []
    for raw_denomination, count in counts.items():
        if isinstance(count, bool) or not isinstance(count, int) or count < 0:
            continue
        try:
            denomination = Decimal(str(raw_denomination))
        except Exception:
            continue
        if not denomination.is_finite() or denomination <= 0:
            continue
        if denomination != denomination.quantize(Decimal("0.01")):
            continue
        rows.append(
            CashSettlementDenomination(
                denomination=denomination.quantize(Decimal("0.01")),
                count=count,
                total=(denomination * count).quantize(Decimal("0.01")),
            )
        )
    return sorted(rows, key=lambda row: row.denomination, reverse=True)


def denominations_total(value: str | None) -> Decimal | None:
    rows = denomination_reads(value)
    if not value or not value.strip():
        return None
    if not rows:
        # Non-empty but unparsable/invalid after normalization should not be treated as zero.
        return Decimal("0.00")
    return sum((row.total for row in rows), Decimal("0.00")).quantize(Decimal("0.01"))


def settlement_expense_read(expense: Expense) -> CashSettlementExpense:
    return CashSettlementExpense(
        id=expense.id,
        title=expense.title or expense.description,
        category=expense.category,
        amount=Decimal(str(expense.amount or 0)),
        payment_method=expense.payment_method,
        status=expense.status,
        business_date=expense.business_date,
        created_at=expense.created_at,
        recipient_name=expense.recipient_name,
        cash_transaction_id=expense.cash_transaction_id,
        created_by_name=person_name(expense.created_by_user),
    )


def current_cycle_audits(
    audits: list[CashSettlementAudit],
) -> tuple[
    CashSettlementAudit | None,
    CashSettlementAudit | None,
    CashSettlementAudit | None,
]:
    """(latest settled, current-cycle approved, latest reopened) events.

    `audits` must be ordered oldest→newest. A settlement or a reopening
    resets the approval: an approval only counts for the cycle whose
    settle precedes it. The latest settle is kept even after a reopen so
    the trail can still show who counted and when.
    """
    settled: CashSettlementAudit | None = None
    approved: CashSettlementAudit | None = None
    reopened: CashSettlementAudit | None = None
    for audit in audits:
        if audit.action == "settled":
            settled = audit
            approved = None
        elif audit.action == "approved":
            approved = audit
        elif audit.action == "reopened":
            reopened = audit
            approved = None
    return settled, approved, reopened


def shift_is_settled(db: Session, shift_id: int | None) -> bool:
    """True when the shift already has a counted drawer (settled)."""
    if shift_id is None:
        return False
    counted = (
        db.query(PosShift.actual_closing_cash)
        .filter(PosShift.id == shift_id)
        .scalar()
    )
    return counted is not None


def invoice_shift_is_settled(db: Session, invoice) -> bool:
    """True when the invoice's shift already has a counted drawer.

    Settled shifts are immutable: their expected snapshot and booked
    correction assume the invoice amounts as counted. Legacy invoices
    without a shift_id cannot be attributed reliably and stay editable.
    """
    return shift_is_settled(db, getattr(invoice, "shift_id", None))


def record_shift_settlement(
    db: Session,
    *,
    shift: PosShift,
    expected: Decimal,
    counted: Decimal,
    note: str | None,
    variance_reason: str | None,
    actor: User,
    occurred_at: datetime,
) -> tuple[CashSettlementAudit, Decimal]:
    """Persist the count, its immutable audit and any cash correction atomically."""
    from app.crud.core_business import apply_cashbox_delta, generate_cash_transaction_no

    counted = counted.quantize(Decimal("0.01"))
    expected = expected.quantize(Decimal("0.01"))
    variance = expected - counted
    correction_id: int | None = None
    if abs(variance) > Decimal("0.01"):
        correction_direction = "in" if variance < 0 else "out"
        # Phase 0: the correction used to be hand-built here, bypassing
        # create_cash_transaction entirely — no balance_after (NULL) and
        # a backdated row, which silently broke the balance chain for
        # every movement after it. It now goes through the same locked
        # vault delta as every other movement. No overdraft refusal: a
        # shortage is recorded reality, the count already happened.
        balance_after = apply_cashbox_delta(
            db, "cash", correction_direction, abs(variance)
        )
        correction = CashTransaction(
            transaction_no=generate_cash_transaction_no(),
            direction=correction_direction,
            type="settlement_correction",
            amount=abs(variance),
            balance_after=balance_after,
            payment_method="cash",
            notes=note or f"تسوية وردية #{shift.id}: {'فائض' if variance < 0 else 'عجز'}",
            user_id=actor.id,
            created_by_user_id=actor.id,
            shift_id=shift.id,
            reference_type="pos_shift",
            reference_id=shift.id,
            reference_no=f"SETTLE-{shift.id}",
            transaction_date=coerce_naive(occurred_at),
        )
        db.add(correction)
        db.flush()
        from app.services.cashbox_reconciliation_service import record_movement_aggregate

        record_movement_aggregate(db, correction, sign=1)
        correction_id = correction.id

    audit = CashSettlementAudit(
        shift_id=shift.id,
        action="settled",
        expected_closing_cash=expected,
        actual_closing_cash=counted,
        variance=variance,
        variance_reason=variance_reason,
        note=note,
        correction_transaction_id=correction_id,
        created_by_user_id=actor.id,
    )
    db.add(audit)
    db.flush()
    log_activity(
        db,
        user_id=actor.id,
        action="cash_settlement_recorded",
        entity_type="pos_shift",
        entity_id=str(shift.id),
        description=(
            f"تسوية وردية #{shift.id}: المتوقع {expected}، "
            f"المحصود {counted}، الفارق {variance}"
        ),
        commit=False,
    )
    return audit, variance


def reopen_shift_settlement(
    db: Session,
    *,
    shift: PosShift,
    actor: User,
    reason: str,
) -> CashSettlementAudit:
    """Void the booked correction, clear the count, append a reopened event.

    Caller holds the shift row lock and has validated state (closed shift
    with a counted drawer). The settled audit stays as history with its
    correction link; the correction itself is voided through the same
    path as a manual void (aggregate sign=-1 + vault delta reversal), so
    the cashbox balance returns to its pre-settlement figure. A later
    settle appends a fresh settled event for the new cycle.
    """
    from app.crud.core_business import reverse_cashbox_delta
    from app.services.cashbox_reconciliation_service import record_movement_aggregate

    audits = (
        db.query(CashSettlementAudit)
        .filter(CashSettlementAudit.shift_id == shift.id)
        .order_by(CashSettlementAudit.created_at, CashSettlementAudit.id)
        .all()
    )
    settled, _, _ = current_cycle_audits(audits)
    if settled is not None:
        expected = settled.expected_closing_cash
        actual = settled.actual_closing_cash
        correction_id = settled.correction_transaction_id
    else:
        # Legacy counted shift without a settled audit (pre-backfill data).
        expected = Decimal(str(shift.expected_closing_cash or 0))
        actual = Decimal(str(shift.actual_closing_cash or 0))
        correction_id = None
    variance = expected - actual

    if correction_id is not None:
        correction = (
            db.query(CashTransaction)
            .filter(CashTransaction.id == correction_id)
            .first()
        )
        if correction is not None and not correction.is_voided:
            correction.is_voided = True
            correction.void_reason = (
                f"Settlement reopened for shift #{shift.id}: {reason}"
            )
            correction.voided_at = utc_now_naive()
            correction.voided_by = actor.id
            db.add(correction)
            db.flush()
            record_movement_aggregate(db, correction, sign=-1)
            reverse_cashbox_delta(db, correction)

    shift.actual_closing_cash = None
    shift.denominations_json = None

    audit = CashSettlementAudit(
        shift_id=shift.id,
        action="reopened",
        expected_closing_cash=expected,
        actual_closing_cash=actual,
        variance=variance,
        note=reason,
        correction_transaction_id=None,
        created_by_user_id=actor.id,
    )
    db.add(audit)
    db.flush()
    log_activity(
        db,
        user_id=actor.id,
        action="cash_settlement_reopened",
        entity_type="pos_shift",
        entity_id=str(shift.id),
        description=f"إعادة فتح تسوية وردية #{shift.id}: {reason}",
        commit=False,
    )
    return audit

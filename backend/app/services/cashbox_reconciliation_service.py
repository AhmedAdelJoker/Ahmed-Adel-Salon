"""Cashbox integrity: vault-balance reconciliation + daily aggregates.

Two invariants guard the money screens:

1. For every payment-method vault, the cached ``cashbox_accounts.balance``
   (maintained under lock by every writer) must equal the signed ledger
   sum. The ledger is append-only truth; the cached row is a lock + a
   shortcut. Drift means a writer bypassed the delta path — exactly the
   class of bug the Phase-0 settlement correction had.
2. The materialized ``cashbox_daily_aggregates`` must total to the same
   movement count and signed sum as the ledger. Reads may use them only
   when this holds; otherwise they fall back to streaming the ledger,
   and the rebuild endpoint recomputes them wholesale.

All timestamps: ``cash_transactions`` stores naive UTC; salon days are
derived through ``utc_to_salon_naive`` so DST never shifts a bucket.
"""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.clock import salon_now, utc_now_naive, utc_to_salon_naive
from app.models.cashbox_account import CashboxAccount
from app.models.cashbox_daily_aggregate import CashboxDailyAggregate
from app.models.cash_transaction import CashTransaction

_ZERO = Decimal("0")


def _money(value) -> Decimal:
    return Decimal(str(value or 0)).quantize(Decimal("0.01"))


def salon_day_of(moment) -> date:
    """Salon-local calendar day for a stored (naive UTC) timestamp."""
    if moment is None:
        return salon_now().date()
    return utc_to_salon_naive(moment).date()


def _method_of(tx) -> str:
    return str(getattr(tx, "payment_method", None) or "cash").strip().lower() or "cash"


def record_movement_aggregate(db: Session, tx, sign: int) -> None:
    """Apply (sign=+1) or undo (sign=-1) one movement in the aggregates.

    Called inside the writer's own transaction: if the movement rolls
    back, its aggregate delta rolls back with it. Flushes so server
    defaults (transaction_date) are visible for bucketing.
    """
    db.flush()
    day = salon_day_of(getattr(tx, "transaction_date", None))
    method = _method_of(tx)
    amount = _money(getattr(tx, "amount", 0))
    row = (
        db.query(CashboxDailyAggregate)
        .filter(
            CashboxDailyAggregate.salon_day == day,
            CashboxDailyAggregate.direction == tx.direction,
            CashboxDailyAggregate.payment_method == method,
            CashboxDailyAggregate.type == tx.type,
        )
        .first()
    )
    if row is None:
        row = CashboxDailyAggregate(
            salon_day=day,
            direction=tx.direction,
            payment_method=method,
            type=tx.type,
            total_amount=_ZERO,
            movement_count=0,
        )
        db.add(row)
    row.total_amount = _money(row.total_amount) + sign * amount
    row.movement_count = int(row.movement_count or 0) + sign


def rebuild_daily_aggregates(db: Session) -> dict:
    """Recompute every aggregate row from the ledger (idempotent)."""
    db.query(CashboxDailyAggregate).delete(synchronize_session=False)
    buckets: dict[tuple, dict] = {}
    movements = 0
    rows = (
        db.query(
            CashTransaction.transaction_date,
            CashTransaction.direction,
            CashTransaction.payment_method,
            CashTransaction.type,
            CashTransaction.amount,
        )
        .filter(
            CashTransaction.is_voided == 0,
            CashTransaction.transaction_date.is_not(None),
        )
        .yield_per(1000)
    )
    for tx_dt, direction, method, tx_type, amount in rows:
        key = (salon_day_of(tx_dt), direction, str(method or "cash").lower(), tx_type)
        bucket = buckets.setdefault(key, {"total": _ZERO, "count": 0})
        bucket["total"] += _money(amount)
        bucket["count"] += 1
        movements += 1
    for (day, direction, method, tx_type), bucket in buckets.items():
        db.add(
            CashboxDailyAggregate(
                salon_day=day,
                direction=direction,
                payment_method=method,
                type=tx_type,
                total_amount=_money(bucket["total"]),
                movement_count=bucket["count"],
            )
        )
    db.flush()
    return {"movements": movements, "aggregate_rows": len(buckets)}


def aggregates_usable(db: Session) -> bool:
    """True when the aggregates provably cover the whole live ledger."""
    agg_count = db.query(func.coalesce(func.sum(CashboxDailyAggregate.movement_count), 0)).scalar() or 0
    if not agg_count:
        return False
    ledger_count = (
        db.query(func.count(CashTransaction.id)).filter(CashTransaction.is_voided == 0).scalar() or 0
    )
    if int(agg_count) != int(ledger_count):
        return False
    # Equal counts are not enough: an aggregate with the right count and a
    # wrong amount would feed the monthly rail a total that disagrees with the
    # statement (which sums the ledger directly). Compare the signed totals
    # per direction as well.
    agg_in = (
        db.query(func.coalesce(func.sum(CashboxDailyAggregate.total_amount), 0))
        .filter(CashboxDailyAggregate.direction == "in")
        .scalar()
        or 0
    )
    agg_out = (
        db.query(func.coalesce(func.sum(CashboxDailyAggregate.total_amount), 0))
        .filter(CashboxDailyAggregate.direction == "out")
        .scalar()
        or 0
    )
    ledger_in = (
        db.query(func.coalesce(func.sum(CashTransaction.amount), 0))
        .filter(CashTransaction.is_voided == 0, CashTransaction.direction == "in")
        .scalar()
        or 0
    )
    ledger_out = (
        db.query(func.coalesce(func.sum(CashTransaction.amount), 0))
        .filter(CashTransaction.is_voided == 0, CashTransaction.direction == "out")
        .scalar()
        or 0
    )
    return _money(agg_in) - _money(agg_out) == _money(ledger_in) - _money(ledger_out)


def reconcile_cashbox(db: Session) -> dict:
    """Compare cached vault balances + aggregates against the ledger."""
    signed_by_method: dict[str, Decimal] = {}
    ledger_rows = (
        db.query(
            func.coalesce(CashTransaction.payment_method, "cash"),
            CashTransaction.direction,
            func.coalesce(func.sum(CashTransaction.amount), 0),
        )
        .filter(CashTransaction.is_voided == 0)
        .group_by(func.coalesce(CashTransaction.payment_method, "cash"), CashTransaction.direction)
        .all()
    )
    for method, direction, total in ledger_rows:
        key = str(method or "cash").lower()
        signed = _money(total)
        signed_by_method[key] = signed_by_method.get(key, _ZERO) + (signed if direction == "in" else -signed)

    accounts = {row.payment_method: _money(row.balance) for row in db.query(CashboxAccount).all()}
    report_accounts = []
    for method in sorted(set(accounts) | set(signed_by_method)):
        cached = accounts.get(method)
        ledger = _money(signed_by_method.get(method, _ZERO))
        delta = None if cached is None else _money(cached - ledger)
        report_accounts.append(
            {
                "payment_method": method,
                "cached_balance": cached,
                "ledger_balance": ledger,
                "delta": delta,
                "ok": cached is not None and delta == _ZERO,
            }
        )

    agg_count = int(
        db.query(func.coalesce(func.sum(CashboxDailyAggregate.movement_count), 0)).scalar() or 0
    )
    agg_signed = _ZERO
    for direction, total in (
        db.query(
            CashboxDailyAggregate.direction,
            func.coalesce(func.sum(CashboxDailyAggregate.total_amount), 0),
        )
        .group_by(CashboxDailyAggregate.direction)
        .all()
    ):
        agg_signed += _money(total) if direction == "in" else -_money(total)
    ledger_count = int(
        db.query(func.count(CashTransaction.id)).filter(CashTransaction.is_voided == 0).scalar() or 0
    )
    ledger_signed = _money(sum(signed_by_method.values(), _ZERO))
    aggregates_ok = agg_count == ledger_count and _money(agg_signed) == ledger_signed

    drifted = [row for row in report_accounts if not row["ok"]]
    return {
        "checked_at": utc_now_naive(),
        "all_ok": not drifted and aggregates_ok,
        "accounts": report_accounts,
        "drifted_accounts": len(drifted),
        "aggregates_ok": aggregates_ok,
        "aggregates_movements": agg_count,
        "ledger_movements": ledger_count,
    }

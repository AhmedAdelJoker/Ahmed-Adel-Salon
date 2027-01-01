"""Monthly cashbox statements and approval.

The owner reads the vault month by month and, once a month has ended, approves
its statement so the numbers are frozen as an accounting reference. Approval is
additive: it does not lock invoices or expenses (that is ``month_closures``),
and it never moves money. It stores the opening balance, the month's movement,
the remaining balance and the breakdowns behind them.
"""

from __future__ import annotations

from calendar import monthrange
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import extract, func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.clock import salon_day_bounds_utc, salon_now, utc_now_naive, utc_to_salon_naive
from app.crud.core_business import create_audit_log
from app.models.cash_transaction import CashTransaction
from app.models.cashbox_daily_aggregate import CashboxDailyAggregate
from app.models.cashbox_month_closure import CashboxMonthClosure
from app.models.user import User

FIRST_ALLOWED_YEAR = 2000
LAST_ALLOWED_YEAR = 2100


class CashboxMonthError(ValueError):
    """Base class for a request the monthly statement refuses."""


class CashboxMonthNotClosed(CashboxMonthError):
    """The month has not ended yet (or is still in the future)."""


class CashboxMonthAlreadyApproved(CashboxMonthError):
    """A statement for this month already exists and stays immutable."""


def _money(value) -> Decimal:
    # Phase 1: Decimal end-to-end (was round(float(...)) — every total
    # on the monthly statement drifted through binary float).
    return Decimal(str(value or 0)).quantize(Decimal("0.01"))


def _jsonable(value):
    """Recursively turn Decimals into floats for JSON-column storage.

    The frozen snapshot is stored as JSON; the JSON serializer cannot
    encode Decimal. Values were floats in storage before Phase 1, so
    converting at the storage boundary keeps the same stored shape
    while the live report stays Decimal.
    """
    if isinstance(value, Decimal):
        return float(value)
    if isinstance(value, dict):
        return {key: _jsonable(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [_jsonable(item) for item in value]
    return value


def _validate(year: int, month: int) -> None:
    if not (FIRST_ALLOWED_YEAR <= year <= LAST_ALLOWED_YEAR):
        raise CashboxMonthError("السنة غير صحيحة")
    if not (1 <= month <= 12):
        raise CashboxMonthError("الشهر غير صحيح")


def _bounds(year: int, month: int) -> tuple[date, date, date]:
    """Return (first day, last day, first day of the next month)."""
    first = date(year, month, 1)
    next_first = date(year + (1 if month == 12 else 0), 1 if month == 12 else month + 1, 1)
    return first, next_first - timedelta(days=1), next_first


def _shift_month(year: int, month: int, delta: int) -> date:
    index = (year * 12) + (month - 1) + delta
    return date(index // 12, index % 12 + 1, 1)


def _sum(
    db: Session,
    direction: str,
    start: date | None = None,
    end: date | None = None,
    *,
    cash: bool | None = None,
    payment_method: str | None = None,
):
    """Sum within salon-day bounds expressed as UTC (stored clock)."""
    q = db.query(func.coalesce(func.sum(CashTransaction.amount), 0)).filter(
        CashTransaction.direction == direction,
        CashTransaction.is_voided == 0,
    )
    if start is not None:
        q = q.filter(CashTransaction.transaction_date >= salon_day_bounds_utc(start)[0])
    if end is not None:
        q = q.filter(CashTransaction.transaction_date <= salon_day_bounds_utc(end)[1])
    method = func.coalesce(CashTransaction.payment_method, "cash")
    if cash is True:
        q = q.filter(method == "cash")
    elif cash is False:
        q = q.filter(method != "cash")
    if payment_method:
        q = q.filter(CashTransaction.payment_method == payment_method)
    return q.scalar() or 0


def _count(db: Session, start: date, end: date) -> int:
    return int(
        db.query(func.count(CashTransaction.id))
        .filter(
            CashTransaction.is_voided == 0,
            CashTransaction.transaction_date >= salon_day_bounds_utc(start)[0],
            CashTransaction.transaction_date <= salon_day_bounds_utc(end)[1],
        )
        .scalar()
        or 0
    )


def _breakdown(db: Session, direction: str, start: date, end: date) -> list[dict]:
    rows = (
        db.query(
            CashTransaction.type,
            func.coalesce(func.sum(CashTransaction.amount), 0).label("total"),
            func.count(CashTransaction.id).label("moves"),
        )
        .filter(
            CashTransaction.is_voided == 0,
            CashTransaction.direction == direction,
            CashTransaction.transaction_date >= salon_day_bounds_utc(start)[0],
            CashTransaction.transaction_date <= salon_day_bounds_utc(end)[1],
        )
        .group_by(CashTransaction.type)
        .order_by(func.sum(CashTransaction.amount).desc())
        .all()
    )
    return [
        {
            "type": str(row.type),
            "value": _money(row.total),
            "count": int(row.moves or 0),
        }
        for row in rows
    ]


def _by_method(db: Session, direction: str, start: date, end: date) -> list[dict]:
    method = func.coalesce(CashTransaction.payment_method, "cash")
    rows = (
        db.query(
            method.label("method"),
            func.coalesce(func.sum(CashTransaction.amount), 0).label("total"),
            func.count(CashTransaction.id).label("moves"),
        )
        .filter(
            CashTransaction.is_voided == 0,
            CashTransaction.direction == direction,
            CashTransaction.transaction_date >= salon_day_bounds_utc(start)[0],
            CashTransaction.transaction_date <= salon_day_bounds_utc(end)[1],
        )
        .group_by(method)
        .order_by(func.sum(CashTransaction.amount).desc())
        .all()
    )
    return [
        {
            "method": str(row.method or "cash"),
            "value": _money(row.total),
            "count": int(row.moves or 0),
        }
        for row in rows
    ]


def _daily(db: Session, year: int, month: int, start: date, end: date) -> list[dict]:
    rows = (
        db.query(
            CashTransaction.transaction_date,
            CashTransaction.direction,
            CashTransaction.amount,
        )
        .filter(
            CashTransaction.is_voided == 0,
            CashTransaction.transaction_date >= salon_day_bounds_utc(start)[0],
            CashTransaction.transaction_date <= salon_day_bounds_utc(end)[1],
        )
        .all()
    )
    by_day: dict[str, dict] = {}
    for tx_dt, direction, amount in rows:
        if tx_dt is None:
            continue
        key = utc_to_salon_naive(tx_dt).date().isoformat()
        bucket = by_day.setdefault(key, {"in": Decimal("0"), "out": Decimal("0"), "count": 0})
        bucket[str(direction)] = Decimal(str(bucket.get(str(direction), 0))) + Decimal(str(amount or 0))
        bucket["count"] += 1

    days: list[dict] = []
    for day_number in range(1, monthrange(year, month)[1] + 1):
        key = date(year, month, day_number).isoformat()
        bucket = by_day.get(key, {"in": Decimal("0"), "out": Decimal("0"), "count": 0})
        days.append(
            {
                "date": key,
                "day": day_number,
                "in": _money(bucket["in"]),
                "out": _money(bucket["out"]),
                "net": _money(bucket["in"] - bucket["out"]),
                "count": int(bucket["count"]),
            }
        )
    return days


def _serialize_closure(closure: CashboxMonthClosure | None) -> dict | None:
    if closure is None:
        return None
    approver = closure.approved_by_user
    approver_name = None
    if approver is not None:
        approver_name = approver.full_name or approver.username
    return {
        "id": int(closure.id),
        "year": int(closure.year),
        "month": int(closure.month),
        "opening_balance": _money(closure.opening_balance),
        "total_in": _money(closure.total_in),
        "total_out": _money(closure.total_out),
        "closing_balance": _money(closure.closing_balance),
        "cash_in": _money(closure.cash_in),
        "cash_out": _money(closure.cash_out),
        "non_cash_in": _money(closure.non_cash_in),
        "non_cash_out": _money(closure.non_cash_out),
        "transaction_count": int(closure.transaction_count or 0),
        "notes": closure.notes,
        "approved_at": closure.approved_at.isoformat() if closure.approved_at else None,
        "approved_by_user_id": closure.approved_by_user_id,
        "approved_by_name": approver_name,
        "snapshot": closure.snapshot,
    }


def build_month_report(db: Session, year: int, month: int) -> dict:
    """Live statement for one month plus the approved snapshot, if any."""
    _validate(year, month)
    first, last, _ = _bounds(year, month)
    today = salon_now().date()

    opening_balance = _money(_sum(db, "in", end=first - timedelta(days=1))) - _money(
        _sum(db, "out", end=first - timedelta(days=1))
    )
    total_in = _money(_sum(db, "in", first, last))
    total_out = _money(_sum(db, "out", first, last))
    cash_in = _money(_sum(db, "in", first, last, cash=True))
    cash_out = _money(_sum(db, "out", first, last, cash=True))
    non_cash_in = _money(_sum(db, "in", first, last, cash=False))
    non_cash_out = _money(_sum(db, "out", first, last, cash=False))
    transaction_count = _count(db, first, last)

    closure = (
        db.query(CashboxMonthClosure)
        .filter(CashboxMonthClosure.year == year, CashboxMonthClosure.month == month)
        .first()
    )
    is_future_month = first > today
    is_current_month = first <= today <= last
    can_approve = last < today and closure is None

    closing_balance = _money(opening_balance + total_in - total_out)
    variance = None
    has_variance = False
    if closure is not None:
        variance = {
            "total_in": _money(total_in - Decimal(str(closure.total_in or 0))),
            "total_out": _money(total_out - Decimal(str(closure.total_out or 0))),
            "net": _money((total_in - total_out) - (Decimal(str(closure.total_in or 0)) - Decimal(str(closure.total_out or 0)))),
            "closing_balance": _money(closing_balance - Decimal(str(closure.closing_balance or 0))),
        }
        has_variance = any(abs(value) >= Decimal("0.01") for value in variance.values())

    return {
        "year": year,
        "month": month,
        "start_date": first.isoformat(),
        "end_date": last.isoformat(),
        "is_current_month": is_current_month,
        "is_future_month": is_future_month,
        "can_approve": can_approve,
        "approved": closure is not None,
        "opening_balance": opening_balance,
        "total_in": total_in,
        "total_out": total_out,
        "net": _money(total_in - total_out),
        "closing_balance": closing_balance,
        "cash_in": cash_in,
        "cash_out": cash_out,
        "cash_balance": _money(cash_in - cash_out),
        "non_cash_in": non_cash_in,
        "non_cash_out": non_cash_out,
        "non_cash_balance": _money(non_cash_in - non_cash_out),
        "transaction_count": transaction_count,
        "days": _daily(db, year, month, first, last),
        "breakdown_in": _breakdown(db, "in", first, last),
        "breakdown_out": _breakdown(db, "out", first, last),
        "by_method_in": _by_method(db, "in", first, last),
        "by_method_out": _by_method(db, "out", first, last),
        "closure": _serialize_closure(closure),
        "variance": variance,
        "has_variance": has_variance,
    }


def _buckets_from_aggregates(db: Session):
    """Month buckets from the daily aggregates, or None when unusable.

    The guard is the aggregate movement count vs the live ledger count:
    exact equality means every writer maintained the table (or a rebuild
    just ran), so the fast path is provably the same numbers.
    """
    from app.services.cashbox_reconciliation_service import aggregates_usable

    if not aggregates_usable(db):
        return None
    buckets: dict[tuple[int, int], dict] = {}
    first_data_date: date | None = None
    for day, direction, total, count in db.query(
        CashboxDailyAggregate.salon_day,
        CashboxDailyAggregate.direction,
        CashboxDailyAggregate.total_amount,
        CashboxDailyAggregate.movement_count,
    ).all():
        if first_data_date is None or day < first_data_date:
            first_data_date = day
        bucket = buckets.setdefault(
            (day.year, day.month),
            {"total_in": Decimal("0"), "total_out": Decimal("0"), "transaction_count": 0},
        )
        bucket[f"total_{direction}"] += Decimal(str(total or 0))
        bucket["transaction_count"] += int(count or 0)
    return buckets, first_data_date


def list_months(db: Session, months: int | None = None) -> dict:
    """Return the salon's month ledger and automatic archive metadata.

    Without an explicit window, the ledger starts at the first non-voided
    movement in salon-local time. The UI uses that boundary for its archive
    while keeping the default selector scoped to the current year.
    """
    today = salon_now().date()
    current_first = today.replace(day=1)
    window = max(1, int(months)) if months is not None else None
    rolling_first = (
        _shift_month(current_first.year, current_first.month, -(window - 1))
        if window is not None
        else None
    )

    # Phase 5: materialized daily aggregates when they provably cover the
    # whole ledger (count-verified inside aggregates_usable); otherwise
    # stream the ledger as before. Buckets + first-date only either way.
    aggregated = _buckets_from_aggregates(db)
    if aggregated is not None:
        buckets, first_data_date = aggregated
    else:
        # Phase 1: stream the ledger instead of materialising every row —
        # this ran on every cashbox page load and grew with the salon's
        # whole history. Buckets + first-date only, Decimal accumulation.
        buckets = {}
        first_data_date = None
        rows = (
            db.query(
                CashTransaction.transaction_date,
                CashTransaction.direction,
                CashTransaction.amount,
            )
            .filter(
                CashTransaction.is_voided == 0,
                CashTransaction.transaction_date.is_not(None),
            )
            .yield_per(1000)
        )
        for tx_dt, direction, amount in rows:
            if tx_dt is None:
                continue
            local_day = utc_to_salon_naive(tx_dt).date()
            if first_data_date is None or local_day < first_data_date:
                first_data_date = local_day
            key = (local_day.year, local_day.month)
            bucket = buckets.setdefault(
                key,
                {"total_in": Decimal("0"), "total_out": Decimal("0"), "transaction_count": 0},
            )
            bucket[f"total_{direction}"] += Decimal(str(amount or 0))
            bucket["transaction_count"] += 1
    first_data_month = (
        first_data_date.replace(day=1) if first_data_date is not None else current_first
    )
    first_month = rolling_first or first_data_month

    closures = {
        (int(row.year), int(row.month)): row
        for row in db.query(CashboxMonthClosure)
        .filter(CashboxMonthClosure.year >= first_month.year)
        .all()
    }

    result = []
    cursor = first_month
    while cursor <= current_first:
        key = (cursor.year, cursor.month)
        bucket = buckets.get(key, {"total_in": 0.0, "total_out": 0.0, "transaction_count": 0})
        closure = closures.get(key)
        total_in = _money(bucket["total_in"])
        total_out = _money(bucket["total_out"])
        result.append(
            {
                "year": cursor.year,
                "month": cursor.month,
                "total_in": total_in,
                "total_out": total_out,
                "net": _money(total_in - total_out),
                "transaction_count": int(bucket["transaction_count"]),
                "approved": closure is not None,
                "approved_at": closure.approved_at.isoformat()
                if closure is not None and closure.approved_at
                else None,
            }
        )
        cursor = _shift_month(cursor.year, cursor.month, 1)

    first = {"year": result[0]["year"], "month": result[0]["month"]} if result else None
    last = {"year": result[-1]["year"], "month": result[-1]["month"]} if result else None
    return {
        "months": result,
        "count": len(result),
        "first": first,
        "last": last,
        "current_year": current_first.year,
        "first_data_date": first_data_date.isoformat() if first_data_date else None,
        "available_years": sorted({row["year"] for row in result}, reverse=True),
    }


def approve_month(
    db: Session,
    year: int,
    month: int,
    *,
    user: User,
    notes: str | None = None,
) -> dict:
    """Freeze the month's statement. Once approved it never changes."""
    _validate(year, month)
    first, last, _ = _bounds(year, month)
    if last >= salon_now().date():
        raise CashboxMonthNotClosed("لا يمكن اعتماد الشهر قبل انتهائه")

    existing = (
        db.query(CashboxMonthClosure)
        .filter(CashboxMonthClosure.year == year, CashboxMonthClosure.month == month)
        .first()
    )
    if existing is not None:
        raise CashboxMonthAlreadyApproved("تم اعتماد تقرير هذا الشهر بالفعل")

    report = build_month_report(db, year, month)
    closure = CashboxMonthClosure(
        year=year,
        month=month,
        opening_balance=report["opening_balance"],
        total_in=report["total_in"],
        total_out=report["total_out"],
        closing_balance=report["closing_balance"],
        cash_in=report["cash_in"],
        cash_out=report["cash_out"],
        non_cash_in=report["non_cash_in"],
        non_cash_out=report["non_cash_out"],
        transaction_count=report["transaction_count"],
        notes=(notes or "").strip()[:500] or None,
        snapshot=_jsonable({
            "days": report["days"],
            "breakdown_in": report["breakdown_in"],
            "breakdown_out": report["breakdown_out"],
            "by_method_in": report["by_method_in"],
            "by_method_out": report["by_method_out"],
        }),
        approved_at=utc_now_naive(),
        approved_by_user_id=user.id,
    )
    db.add(closure)
    try:
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise CashboxMonthAlreadyApproved("تم اعتماد تقرير هذا الشهر بالفعل") from exc

    create_audit_log(
        db,
        action="CASHBOX_MONTH_APPROVED",
        entity_name="cashbox_month_closures",
        entity_id=closure.id,
        user_id=user.id,
        user_name=user.full_name or user.username,
        new_values=_jsonable({
            "year": year,
            "month": month,
            "opening_balance": report["opening_balance"],
            "total_in": report["total_in"],
            "total_out": report["total_out"],
            "closing_balance": report["closing_balance"],
            "transaction_count": report["transaction_count"],
        }),
        commit=False,
    )
    db.commit()
    db.refresh(closure)
    return build_month_report(db, year, month)

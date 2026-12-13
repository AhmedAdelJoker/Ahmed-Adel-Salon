"""Daily ledger rollups: compute once per salon day, serve from the row.

A rollup row uses exactly the daily-summary ledger definitions (non-draft,
non-void invoices inside the salon-day UTC window; approved/recorded
expenses by business date) so a rolled-up day and a live daily summary
agree to the cent. `refresh_daily_rollup` recomputes and upserts one day;
`list_daily_rollups` backfills missing days in the requested range.
"""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy.orm import Session

from app.core.clock import salon_day_bounds_utc, salon_now, utc_now_naive
from app.models.daily_rollup import DailyRollup
from app.models.expense import Expense
from app.models.invoice import Invoice
from app.services.financial_summary import as_day, expense_scope

# Backfilling a long range over the live tables would itself be the scan
# the rollup exists to avoid; 92 days is a quarter — enough for monthly
# and quarterly views, bounded for a first call.
MAX_ROLLUP_RANGE_DAYS = 92

ZERO = Decimal("0.00")


def _money(value) -> Decimal:
    return Decimal(str(value or 0)).quantize(Decimal("0.01"))


def compute_day_aggregates(db: Session, day: date) -> dict:
    """Ledger aggregates for one salon day (same scope as daily-summary)."""
    from sqlalchemy import func

    start_utc, end_utc = salon_day_bounds_utc(day)
    agg = (
        db.query(
            func.sum(Invoice.total_amount).label("total"),
            func.sum(Invoice.subtotal_amount).label("gross"),
            func.sum(Invoice.discount_amount).label("discount"),
            func.sum(Invoice.tax_amount).label("tax"),
            func.count(Invoice.id).label("count"),
        )
        .filter(
            Invoice.created_at >= start_utc,
            Invoice.created_at <= end_utc,
            Invoice.is_draft.is_(False),
            Invoice.is_voided.is_(False),
        )
        .one()
    )
    cash_sales = card_sales = split_sales = ZERO
    for method, amount in (
        db.query(Invoice.payment_method, func.sum(Invoice.total_amount))
        .filter(
            Invoice.created_at >= start_utc,
            Invoice.created_at <= end_utc,
            Invoice.is_draft.is_(False),
            Invoice.is_voided.is_(False),
        )
        .group_by(Invoice.payment_method)
        .all()
    ):
        amount = _money(amount)
        key = str(method or "cash").strip().lower()
        if key == "cash":
            cash_sales += amount
        elif key == "card":
            card_sales += amount
        else:
            split_sales += amount

    expenses_total = _money(
        db.query(func.sum(Expense.amount))
        .filter(
            Expense.business_date == day,
            Expense.status.in_(("approved", "recorded")),
        )
        .scalar()
    )
    gross = _money(agg.gross)
    discounts = _money(agg.discount)
    # Financial-reports definition: approved only, salon business day via
    # expense_scope (business_date first, expense_date fallback) — the
    # exact scope build_financial_summary totals with. Additive column:
    # expenses_total above keeps the daily-summary definition intact.
    expenses_approved = _money(
        expense_scope(
            db.query(func.sum(Expense.amount)),
            day,
            day,
        ).scalar()
    )
    return {
        "gross_sales": gross,
        "discounts": discounts,
        "tax_total": _money(agg.tax),
        "net_sales": (gross - discounts).quantize(Decimal("0.01")),
        "total_sales": _money(agg.total),
        "cash_sales": cash_sales.quantize(Decimal("0.01")),
        "card_sales": card_sales.quantize(Decimal("0.01")),
        "split_sales": split_sales.quantize(Decimal("0.01")),
        "invoice_count": int(agg.count or 0),
        "expenses_total": expenses_total,
        "expenses_approved": expenses_approved,
    }


def refresh_daily_rollup(db: Session, day: date) -> DailyRollup:
    """Recompute one day and upsert its rollup row (commits)."""
    values = compute_day_aggregates(db, day)
    row = db.query(DailyRollup).filter(DailyRollup.rollup_date == day).first()
    if row is None:
        row = DailyRollup(rollup_date=day, **values)
        db.add(row)
    else:
        for key, value in values.items():
            setattr(row, key, value)
    row.generated_at = utc_now_naive()
    db.commit()
    db.refresh(row)
    return row


def resolve_rollup_range(
    from_date: str | None, to_date: str | None
) -> tuple[date, date]:
    """Salon-day range for a rollup request (defaults: last 30 days)."""
    to_day = as_day(to_date) or salon_now().date()
    from_day = as_day(from_date) or (to_day - timedelta(days=29))
    if from_day > to_day:
        from_day, to_day = to_day, from_day
    if (to_day - from_day).days + 1 > MAX_ROLLUP_RANGE_DAYS:
        raise ValueError(
            f"النطاق يتجاوز {MAX_ROLLUP_RANGE_DAYS} يومًا؛ قلّص الفترة أو املأ الأيام عبر التحديث التدريجي"
        )
    return from_day, to_day


def list_daily_rollups(
    db: Session, from_day: date, to_day: date, *, force_refresh: bool = False
) -> list[DailyRollup]:
    """Rows for [from_day, to_day] ascending; missing days are computed."""
    rows: dict[date, DailyRollup] = {
        row.rollup_date: row
        for row in db.query(DailyRollup)
        .filter(
            DailyRollup.rollup_date >= from_day,
            DailyRollup.rollup_date <= to_day,
        )
        .all()
    }
    today = salon_now().date()
    day = from_day
    result: list[DailyRollup] = []
    while day <= to_day:
        row = rows.get(day)
        # Today is still trading: its stored row is only a snapshot, so a
        # read always recomputes it. Past days are served from the row
        # unless the caller forces a refresh.
        if row is None or force_refresh or day == today:
            row = refresh_daily_rollup(db, day)
        result.append(row)
        day += timedelta(days=1)
    return result


def list_financial_rollups(
    db: Session, from_day: date, to_day: date
) -> list[DailyRollup]:
    """Rollup rows for [from_day, to_day] with the financial column filled.

    Mirrors `list_daily_rollups` (missing days backfilled, today always
    live) and additionally recomputes rows written before the financial
    integration (``expenses_approved IS NULL``). Callers serve closed
    days from these rows and compute today live. Range is the caller's
    responsibility to bound (financial series caps at 92 days).
    """
    rows: dict[date, DailyRollup] = {
        row.rollup_date: row
        for row in db.query(DailyRollup)
        .filter(
            DailyRollup.rollup_date >= from_day,
            DailyRollup.rollup_date <= to_day,
        )
        .all()
    }
    today = salon_now().date()
    result: list[DailyRollup] = []
    day = from_day
    while day <= to_day:
        row = rows.get(day)
        if row is None or row.expenses_approved is None or day == today:
            row = refresh_daily_rollup(db, day)
        result.append(row)
        day += timedelta(days=1)
    return result


def rollup_to_dict(row: DailyRollup) -> dict:
    return {
        "date": row.rollup_date.isoformat(),
        "gross_sales": float(row.gross_sales or 0),
        "discounts": float(row.discounts or 0),
        "tax_total": float(row.tax_total or 0),
        "net_sales": float(row.net_sales or 0),
        "total_sales": float(row.total_sales or 0),
        "cash_sales": float(row.cash_sales or 0),
        "card_sales": float(row.card_sales or 0),
        "split_sales": float(row.split_sales or 0),
        "invoice_count": int(row.invoice_count or 0),
        "expenses_total": float(row.expenses_total or 0),
        "expenses_approved": (
            float(row.expenses_approved) if row.expenses_approved is not None else None
        ),
        "generated_at": row.generated_at.isoformat() if row.generated_at else None,
    }

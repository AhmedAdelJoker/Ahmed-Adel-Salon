"""Cashbox aggregates: period stats and the ledger pulse.

Extracted from the cashbox endpoint (Phase 2): the router owns HTTP,
permissions and status codes; aggregation math lives here, Decimal
end-to-end, bucketed by salon-local day.

``build_stats`` answers "where does the money stand for this period"
(summary + 7-day trend + type/method splits). ``build_insights`` answers
"what did the last N days feel like" (totals, best/worst day, largest
outflow). Both are served directly and composed by ``/cashbox/overview``.
"""

from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.clock import salon_day_bounds_utc, salon_now, utc_now_naive, utc_to_salon_naive
from app.crud.core_business import _resolve_period_bounds_utc, get_dashboard_core_summary
from app.models.cash_transaction import CashTransaction


def _drawer_snapshot(db: Session, summary: dict) -> dict:
    """Expected cash physically in the drawer right now.

    Phase 3: computed with ``shift_window_totals`` — the one implementation
    behind the POS tiles and the shift-close arithmetic (shift-linked
    attribution, split payments, cash expenses) — instead of the dashboard
    summary's approximation (opening + whole-invoice cash sales, ignoring
    cash expenses and splits). ``balance`` therefore *is* the expected
    drawer cash while a shift is open; with no open shift it falls back to
    the summary's vault figure.
    """
    fallback = {
        "balance": summary.get("drawer_balance", 0),
        "open_shifts": summary.get("drawer_open_shifts", 0),
        "expected_cash": None,
        "opening_cash": None,
    }
    try:
        from app.models.pos_shift import PosShift
        from app.services.pos_shift_service import shift_window_totals

        open_shifts = (
            db.query(PosShift)
            .filter(PosShift.status == "open")
            .order_by(PosShift.opened_at.desc())
            .all()
        )
        if not open_shifts:
            return fallback

        total_expected = Decimal("0")
        total_opening = Decimal("0")
        for shift in open_shifts:
            totals = shift_window_totals(
                db,
                user_id=shift.user_id,
                start=shift.opened_at,
                end=utc_now_naive(),
                opening_cash=Decimal(str(shift.opening_cash or 0)),
                shift_id=shift.id,
            )
            total_expected += Decimal(str(totals["expected_closing_cash"] or 0))
            total_opening += Decimal(str(shift.opening_cash or 0))
        return {
            "balance": total_expected,
            "open_shifts": len(open_shifts),
            "expected_cash": total_expected,
            "opening_cash": total_opening,
        }
    except Exception:
        return fallback


# Anomaly defaults (owner-approved, Phase 3): a duplicate is the same
# creator booking the same amount/direction/method within a minute; a
# manual withdrawal over the threshold is worth a second pair of eyes;
# more than three voids by one person in a salon day is a pattern.
DUPLICATE_WINDOW_SECONDS = 60
LARGE_MANUAL_WITHDRAW_THRESHOLD = Decimal("10000")
MAX_VOIDS_PER_ACTOR_PER_DAY = 3
_ANOMALY_LIMIT = 20


def _build_anomalies(db: Session, since_dt, end_dt) -> list[dict]:
    """Possible mistakes/fraud patterns in the window — flags, never blocks.

    Only hand-written movements are scanned for duplicates/exposure: a
    POS-generated movement has an invoice behind it, while a manual one
    exists only because someone typed it — exactly where a double-entry
    or a quiet large withdrawal would hide.
    """
    from app.models.user import User

    anomalies: list[dict] = []
    actor_ids: set[int] = set()

    manual_rows = (
        db.query(
            CashTransaction.id,
            CashTransaction.transaction_no,
            CashTransaction.direction,
            CashTransaction.amount,
            CashTransaction.payment_method,
            CashTransaction.created_by_user_id,
            CashTransaction.transaction_date,
            CashTransaction.type,
        )
        .filter(
            CashTransaction.is_voided == 0,
            CashTransaction.type.in_(["manual_deposit", "manual_withdraw"]),
            CashTransaction.transaction_date >= since_dt,
            CashTransaction.transaction_date <= end_dt,
        )
        .order_by(CashTransaction.transaction_date.asc(), CashTransaction.id.asc())
        .yield_per(500)
    )
    last_by_key: dict = {}
    for row in manual_rows:
        if row.transaction_date is None:
            continue
        if row.created_by_user_id is not None:
            actor_ids.add(row.created_by_user_id)
        amount = Decimal(str(row.amount or 0))
        if row.type == "manual_withdraw" and amount > LARGE_MANUAL_WITHDRAW_THRESHOLD:
            anomalies.append(
                {
                    "kind": "large_manual_withdraw",
                    "severity": "danger",
                    "amount": amount,
                    "actor_user_id": row.created_by_user_id,
                    "occurred_at": row.transaction_date,
                    "transaction_ids": [int(row.id)],
                    "transaction_nos": [row.transaction_no] if row.transaction_no else [],
                }
            )
        key = (
            row.direction,
            str(amount),
            str(row.payment_method or "cash").lower(),
            row.created_by_user_id,
        )
        prev = last_by_key.get(key)
        if prev is not None:
            delta = (row.transaction_date - prev[0]).total_seconds()
            if 0 <= delta <= DUPLICATE_WINDOW_SECONDS:
                anomalies.append(
                    {
                        "kind": "possible_duplicate",
                        "severity": "warning",
                        "amount": amount,
                        "actor_user_id": row.created_by_user_id,
                        "occurred_at": row.transaction_date,
                        "window_seconds": int(delta),
                        "transaction_ids": [int(prev[1]), int(row.id)],
                        "transaction_nos": [n for n in (prev[2], row.transaction_no) if n],
                    }
                )
        last_by_key[key] = (row.transaction_date, row.id, row.transaction_no)

    void_groups: dict = {}
    void_rows = (
        db.query(
            CashTransaction.id,
            CashTransaction.transaction_no,
            CashTransaction.voided_by,
            CashTransaction.voided_at,
        )
        .filter(
            CashTransaction.is_voided == True,  # noqa: E712
            CashTransaction.voided_by.is_not(None),
            CashTransaction.voided_at >= since_dt,
            CashTransaction.voided_at <= end_dt,
        )
        .order_by(CashTransaction.voided_at.asc(), CashTransaction.id.asc())
        .yield_per(500)
    )
    for row in void_rows:
        if row.voided_at is None:
            continue
        actor_ids.add(row.voided_by)
        day = utc_to_salon_naive(row.voided_at).date().isoformat()
        group = void_groups.setdefault(
            (day, row.voided_by),
            {"ids": [], "nos": [], "last": row.voided_at},
        )
        group["ids"].append(int(row.id))
        if row.transaction_no:
            group["nos"].append(row.transaction_no)
        group["last"] = row.voided_at
    for (day, actor_id), group in void_groups.items():
        if len(group["ids"]) > MAX_VOIDS_PER_ACTOR_PER_DAY:
            anomalies.append(
                {
                    "kind": "repeated_voids",
                    "severity": "warning",
                    "count": len(group["ids"]),
                    "actor_user_id": actor_id,
                    "day": day,
                    "occurred_at": group["last"],
                    "transaction_ids": group["ids"],
                    "transaction_nos": group["nos"],
                }
            )

    actor_names: dict[int, str] = {}
    if actor_ids:
        for user_id, full_name, username in (
            db.query(User.id, User.full_name, User.username).filter(User.id.in_(actor_ids)).all()
        ):
            actor_names[user_id] = full_name or username or ""
    for anomaly in anomalies:
        anomaly["actor_name"] = actor_names.get(anomaly.get("actor_user_id") or -1)

    anomalies.sort(key=lambda item: item.get("occurred_at") or since_dt, reverse=True)
    return anomalies[:_ANOMALY_LIMIT]


def build_stats(db: Session, period, from_date, to_date) -> dict:
    """Aggregated stats: 7-day trend + breakdown + cash vs non-cash.

    Uses salon-local day boundaries (converted to UTC bounds) so results remain
    correct around local midnight. The breakdown and payment-method split are
    filtered by the same period as the summary. Phase 1: extracted from the
    /stats endpoint so /overview can serve the whole header in one call,
    and every accumulation is Decimal (no float drift on the money path).
    """
    summary = get_dashboard_core_summary(db, period=period, from_date=from_date, to_date=to_date)

    today = salon_now().date()
    trend_start = today - timedelta(days=6)
    trend_start_dt, _ = salon_day_bounds_utc(trend_start)
    _, trend_end_dt = salon_day_bounds_utc(today)

    trend_rows = (
        db.query(
            CashTransaction.transaction_date,
            CashTransaction.direction,
            CashTransaction.payment_method,
            CashTransaction.amount,
        )
        .filter(
            CashTransaction.is_voided == 0,
            CashTransaction.transaction_date >= trend_start_dt,
            CashTransaction.transaction_date <= trend_end_dt,
        )
        .all()
    )
    by_day: dict[str, dict[str, Decimal]] = {}
    for tx_dt, direction, payment_method, amount in trend_rows:
        if tx_dt is None:
            continue
        day_key = utc_to_salon_naive(tx_dt).date().isoformat()
        bucket = by_day.setdefault(
            day_key,
            {"in": Decimal("0"), "out": Decimal("0"), "cash_in": Decimal("0")},
        )
        amt = Decimal(str(amount or 0))
        if str(direction) == "in":
            bucket["in"] += amt
            if str(payment_method or "cash") == "cash":
                bucket["cash_in"] += amt
        elif str(direction) == "out":
            bucket["out"] += amt

    day_names = ["الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت", "الأحد"]
    trend = []
    for offset in range(6, -1, -1):
        day = today - timedelta(days=offset)
        key = day.isoformat()
        pair = by_day.get(
            key,
            {"in": Decimal("0"), "out": Decimal("0"), "cash_in": Decimal("0")},
        )
        day_in = pair.get("in", Decimal("0"))
        day_out = pair.get("out", Decimal("0"))
        cash_in = pair.get("cash_in", Decimal("0"))
        trend.append({
            "date": key,
            "label": day_names[day.weekday()],
            "in": day_in,
            "out": day_out,
            "net": day_in - day_out,
            "cash_in": cash_in,
            "non_cash_in": day_in - cash_in,
        })

    period_start_dt, period_end_dt, _, _, _ = _resolve_period_bounds_utc(period, from_date, to_date)

    def _type_totals(direction: str):
        q = db.query(
            CashTransaction.type, func.sum(CashTransaction.amount).label("total")
        ).filter(
            CashTransaction.is_voided == 0,
            CashTransaction.direction == direction,
        )
        if period_start_dt and period_end_dt:
            q = q.filter(
                CashTransaction.transaction_date >= period_start_dt,
                CashTransaction.transaction_date <= period_end_dt,
            )
        return [
            {"type": r.type, "value": Decimal(str(r.total or 0)).quantize(Decimal("0.01"))}
            for r in q.group_by(CashTransaction.type).all()
        ]

    breakdown_in = _type_totals("in")
    breakdown_out = _type_totals("out")
    breakdown = list(breakdown_in)

    pm_query = db.query(
        CashTransaction.payment_method, func.sum(CashTransaction.amount).label("total")
    ).filter(
        CashTransaction.is_voided == 0,
        CashTransaction.direction == "in",
    )
    if period_start_dt and period_end_dt:
        pm_query = pm_query.filter(
            CashTransaction.transaction_date >= period_start_dt,
            CashTransaction.transaction_date <= period_end_dt,
        )
    pm_rows = pm_query.group_by(CashTransaction.payment_method).all()
    by_method = [
        {"method": (r.payment_method or "cash"), "value": Decimal(str(r.total or 0)).quantize(Decimal("0.01"))}
        for r in pm_rows
    ]

    drawer = _drawer_snapshot(db, summary)

    return {
        "summary": summary,
        "trend": trend,
        "breakdown": breakdown,
        "breakdown_in": breakdown_in,
        "breakdown_out": breakdown_out,
        "by_method": by_method,
        "drawer": drawer,
    }


def build_insights(db: Session, days: int) -> dict:
    """Last-days ledger pulse for the cashbox screen.

    Buckets by salon-local day (UTC bounds) to avoid midnight misattribution.
    Phase 1: Decimal accumulation throughout (was float sums over the
    whole window).
    """
    today = salon_now().date()
    since_day = today - timedelta(days=days - 1)
    since_dt, _ = salon_day_bounds_utc(since_day)
    _, end_dt = salon_day_bounds_utc(today)

    # Streamed: a 365-day window can hold a full history of movements and
    # only the per-day buckets (not the rows) need to stay in memory.
    tx_rows = (
        db.query(
            CashTransaction.transaction_date,
            CashTransaction.direction,
            CashTransaction.amount,
        )
        .filter(
            CashTransaction.is_voided == 0,
            CashTransaction.transaction_date >= since_dt,
            CashTransaction.transaction_date <= end_dt,
        )
        .yield_per(500)
    )

    by_day: dict[str, dict[str, Decimal | int]] = {}
    total_in = Decimal("0")
    total_out = Decimal("0")
    moves_in = 0
    moves_out = 0
    for tx_dt, direction, amount in tx_rows:
        if tx_dt is None:
            continue
        day_key = utc_to_salon_naive(tx_dt).date().isoformat()
        bucket = by_day.setdefault(day_key, {"net": Decimal("0"), "moves_in": 0, "moves_out": 0})
        amt = Decimal(str(amount or 0))
        if str(direction) == "in":
            total_in += amt
            moves_in += 1
            bucket["net"] = Decimal(str(bucket["net"])) + amt
            bucket["moves_in"] = int(bucket["moves_in"]) + 1
        elif str(direction) == "out":
            total_out += amt
            moves_out += 1
            bucket["net"] = Decimal(str(bucket["net"])) - amt
            bucket["moves_out"] = int(bucket["moves_out"]) + 1

    series = [
        {
            "day": day_key,
            "net": bucket["net"],
            "moves_in": int(bucket["moves_in"]),
            "moves_out": int(bucket["moves_out"]),
        }
        for day_key, bucket in sorted(by_day.items())
    ]
    net = total_in - total_out
    best_day = max(series, key=lambda item: item["net"]) if series else None
    worst_day = min(series, key=lambda item: item["net"]) if series else None

    largest_outflow = (
        db.query(CashTransaction)
        .filter(
            CashTransaction.is_voided == 0,
            CashTransaction.direction == "out",
            CashTransaction.transaction_date >= since_dt,
            CashTransaction.transaction_date <= end_dt,
        )
        .order_by(CashTransaction.amount.desc())
        .first()
    )
    top_expense_rows = (
        db.query(CashTransaction.type, func.sum(CashTransaction.amount).label("total"))
        .filter(
            CashTransaction.is_voided == 0,
            CashTransaction.direction == "out",
            CashTransaction.transaction_date >= since_dt,
            CashTransaction.transaction_date <= end_dt,
        )
        .group_by(CashTransaction.type)
        .order_by(func.sum(CashTransaction.amount).desc())
        .limit(3)
        .all()
    )

    return {
        "days": days,
        "total_in": total_in,
        "total_out": total_out,
        "net": net,
        "moves_in": moves_in,
        "moves_out": moves_out,
        "active_days": len(series),
        "avg_daily_net": (net / days).quantize(Decimal("0.01")) if days else Decimal("0"),
        "best_day": best_day,
        "worst_day": worst_day,
        "largest_outflow": (
            {
                "id": int(largest_outflow.id),
                "amount": Decimal(str(largest_outflow.amount or 0)),
                "type": largest_outflow.type,
                "notes": largest_outflow.notes,
                "created_at": largest_outflow.created_at.isoformat()
                if largest_outflow.created_at
                else None,
            }
            if largest_outflow is not None
            else None
        ),
        "top_expense_types": [
            {"type": row.type, "value": Decimal(str(row.total or 0)).quantize(Decimal("0.01"))}
            for row in top_expense_rows
        ],
        "series": series,
        "anomalies": _build_anomalies(db, since_dt, end_dt),
    }

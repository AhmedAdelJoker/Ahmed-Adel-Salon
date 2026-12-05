"""Operational cockpit numbers, computed on the server.

This is the server twin of the browser aggregation that used to live in
``frontend/src/features/operational-reports/aggregate.ts``. The page pulled
up to ~5,000 invoices, 6,000 cash movements and 6,000 appointments (twice,
current + previous window, re-pulled every 60 seconds) and reduced them in
the browser. Every figure here is the same reduction over the same scopes,
run once against the database:

- operating cash flow excludes owner deposits/withdrawals and internal
  balance movements (reported separately), voided movements never count,
  and a salary-advance reversal *reduces* expenses;
- revenue is the net invoice total (drafts and voids excluded), allocated
  across lines in proportion to line gross so staff revenue reconciles
  with the sales KPI by construction;
- products are not services; a line's performer is ``item.employee_id``
  with the invoice barber as fallback; commission is the per-line snapshot
  the POS stored at sale time (the same basis payroll pays on);
- appointments bucket by their status sets, demand by local hour.

One failing section degrades only its own panel (``failures`` flags),
mirroring the per-source degradation the page already had.
"""

from __future__ import annotations

import re
import unicodedata
from collections import defaultdict
from datetime import date
from decimal import Decimal
from typing import Any

from sqlalchemy import or_
from sqlalchemy.orm import Session, selectinload

from app.core.clock import salon_now, utc_to_salon_naive
from app.models.appointment import Appointment
from app.models.business_settings import BusinessSettings
from app.models.cash_transaction import CashTransaction
from app.models.employee import Employee
from app.models.invoice import Invoice
from app.services.financial_summary import day_span, money_bounds, previous_window, window_days

MAX_RANGE_DAYS = 366
DEFAULT_LEDGER_LIMIT = 2000

INTERNAL_TRANSFER_TYPES = {
    "manual_deposit",
    "manual_withdraw",
    "opening_balance",
    "settlement",
    "internal_transfer",
    "cash_transfer",
    "vault_transfer",
}

PAYMENT_METHOD_KEYS = {
    "cash": "opRep.methods.cash",
    "card": "opRep.methods.card",
    "credit_card": "opRep.methods.card",
    "visa": "opRep.methods.visa",
    "mastercard": "opRep.methods.mastercard",
    "wallet": "opRep.methods.wallet",
    "instapay": "opRep.methods.instapay",
    "bank_transfer": "opRep.methods.bankTransfer",
    "bank_card": "opRep.methods.card",
    "vodafone_cash": "opRep.methods.vodafoneCash",
    "orange_money": "opRep.methods.orangeMoney",
    "non_cash": "opRep.methods.nonCash",
}
PAYMENT_METHOD_FALLBACK_KEY = "opRep.methods.other"

TRANSACTION_TYPE_KEYS = {
    "invoice_payment": "opRep.types.invoicePayment",
    "invoice": "opRep.types.invoicePayment",
    "expense_payment": "opRep.types.expensePayment",
    "expense": "opRep.types.expensePayment",
    "payroll_payment": "opRep.types.payrollPayment",
    "salary_payment": "opRep.types.payrollPayment",
    "salary_advance": "opRep.types.salaryAdvance",
    "salary_advance_reversal": "opRep.types.salaryAdvance",
    "manual_deposit": "opRep.types.manualDeposit",
    "manual_withdraw": "opRep.types.manualWithdraw",
    "opening_balance": "opRep.types.openingBalance",
    "settlement": "opRep.types.settlement",
    "supplier_payment": "opRep.types.supplierPayment",
    "rent": "opRep.types.rent",
    "utilities": "opRep.types.utilities",
}
TRANSACTION_TYPE_FALLBACK_KEY = "opRep.types.other"

COMPLETED_STATUSES = {
    "completed", "complete", "done", "finished", "invoiced", "served",
    "checked_out", "checked-out", "completed_unpaid", "ready_for_payment", "paid",
}
CANCELLED_STATUSES = {
    "cancelled", "canceled", "auto_cancelled", "auto-cancelled", "autocancelled",
    "rejected", "declined", "expired", "void", "voided",
}
NO_SHOW_STATUSES = {"no_show", "noshow", "no-show", "absent", "missed"}


class OperationalRangeTooLarge(ValueError):
    """The requested window exceeds what one report may span."""


def _resolve_window(from_day, to_day):
    """window_days, with its range errors translated to our 422 type.

    window_days raises a plain ValueError for spans over MAX_RANGE_DAYS
    before the explicit length check below can run, so without this the
    endpoints' OperationalRangeTooLarge handling never fired and a wide
    range surfaced as a 500.
    """
    try:
        return window_days(from_day, to_day)
    except ValueError as exc:
        raise OperationalRangeTooLarge(str(exc)) from exc


def _dec(value: Any) -> Decimal:
    if value is None:
        return Decimal("0")
    try:
        return Decimal(str(value))
    except Exception:
        return Decimal("0")


def _money(value: Decimal) -> float:
    return float(value.quantize(Decimal("0.01")))


def _num(value: Decimal) -> float:
    """Counts: int when integral (quantities), else rounded float."""
    rounded = value.quantize(Decimal("0.01"))
    return int(rounded) if rounded == rounded.to_integral_value() else float(rounded)


def _salon_day(value) -> date | None:
    if value is None:
        return None
    try:
        return utc_to_salon_naive(value).date()
    except Exception:
        return None


def _salon_time(value) -> str:
    if value is None:
        return ""
    try:
        return utc_to_salon_naive(value).strftime("%H:%M")
    except Exception:
        return ""


def _day_label(day: date) -> str:
    return day.strftime("%d/%m")


def _payment_key(method: Any) -> str:
    raw = str(method or "").strip().lower()
    if not raw:
        return PAYMENT_METHOD_FALLBACK_KEY
    return PAYMENT_METHOD_KEYS.get(raw, PAYMENT_METHOD_FALLBACK_KEY)


def _type_key(tx_type: Any) -> str:
    raw = str(tx_type or "").strip().lower()
    return TRANSACTION_TYPE_KEYS.get(raw, TRANSACTION_TYPE_FALLBACK_KEY)


def _normalize_name(name: Any) -> str:
    text = unicodedata.normalize("NFKC", str(name or ""))
    text = re.sub(r"[\u064B-\u065F\u0670]", "", text)
    return re.sub(r"\s+", " ", text).strip().lower()


# --------------------------------------------------------------------------- #
# cashbox
# --------------------------------------------------------------------------- #
def _cash_rows_in_window(db: Session, start: date, end: date) -> list:
    start_utc, end_utc = money_bounds(start, end)
    return (
        db.query(CashTransaction)
        .filter(
            or_(
                CashTransaction.created_at.between(start_utc, end_utc),
                CashTransaction.transaction_date.between(start_utc, end_utc),
            )
        )
        .all()
    )


def _ledger_row(tx, day: date, direction: str, type_key: str, method_key: str, voided: bool, amount: Decimal) -> dict[str, Any]:
    return {
        "id": tx.id,
        "date": day.isoformat(),
        "time": _salon_time(tx.created_at),
        "note": ((tx.notes if tx.notes is not None else (tx.reference_no or "")) or "").strip(),
        "category": type_key,
        "type": str(tx.type or ""),
        "type_label_key": type_key,
        "direction": direction,
        "amount": _money(amount),
        "method": str(tx.payment_method or ""),
        "method_label_key": method_key,
        "reference_no": str(tx.reference_no or ""),
        "voided": voided,
        "_sort_stamp": tx.created_at.isoformat() if tx.created_at else "",
    }


def _cash_section(db: Session, start: date, end: date, ledger_limit: int) -> dict[str, Any]:
    rows = _cash_rows_in_window(db, start, end)

    timeline: dict[date, dict[str, Decimal]] = {}
    categories: dict[str, Decimal] = defaultdict(Decimal)
    methods: dict[str, Decimal] = defaultdict(Decimal)
    ledger_rows: list[tuple[date, Any, dict[str, Any]]] = []

    income = expenses = owner_deposits = owner_withdrawals = internal_net = Decimal("0")
    voided_count = 0
    voided_value = Decimal("0")

    def bucket(day: date) -> dict[str, Decimal]:
        return timeline.setdefault(day, {"income": Decimal("0"), "expenses": Decimal("0")})

    for tx in rows:
        stamp = tx.transaction_date or tx.created_at
        day = _salon_day(stamp)
        if day is None or not (start <= day <= end):
            continue
        amount = _dec(tx.amount)
        direction = "in" if str(tx.direction or "").lower() == "in" else "out"
        raw_type = str(tx.type or "").strip().lower()
        type_key = _type_key(raw_type)
        method_key = _payment_key(tx.payment_method)
        voided = bool(tx.is_voided)

        ledger_rows.append(
            (day, tx.created_at, _ledger_row(tx, day, direction, type_key, method_key, voided, amount))
        )

        if voided:
            voided_count += 1
            voided_value += amount
            continue

        if raw_type == "salary_advance_reversal":
            signed = -amount if direction == "in" else amount
            expenses += signed
            bucket(day)["expenses"] += signed
            categories[type_key] += signed
            continue
        if raw_type == "manual_deposit":
            owner_deposits += amount
            continue
        if raw_type == "manual_withdraw":
            owner_withdrawals += amount
            continue
        if raw_type in INTERNAL_TRANSFER_TYPES:
            internal_net += amount if direction == "in" else -amount
            continue

        day_bucket = bucket(day)
        if direction == "in":
            income += amount
            day_bucket["income"] += amount
            methods[method_key] += amount
        else:
            expenses += amount
            day_bucket["expenses"] += amount
            categories[type_key] += amount

    series = []
    for day in day_span(start, end):
        b = timeline.get(day, {"income": Decimal("0"), "expenses": Decimal("0")})
        series.append(
            {
                "date": day.isoformat(),
                "label": _day_label(day),
                "income": _money(b["income"]),
                "expenses": _money(b["expenses"]),
                "net": _money(b["income"] - b["expenses"]),
            }
        )

    net = income - expenses
    ledger_rows.sort(key=lambda item: (item[0].isoformat(), item[2]["_sort_stamp"]), reverse=True)
    total_rows = len(ledger_rows)
    capped = ledger_rows[:ledger_limit] if ledger_limit > 0 else []
    for _, _, row in capped:
        row.pop("_sort_stamp", None)

    return {
        "income": _money(income),
        "expenses": _money(expenses),
        "net": _money(net),
        "margin_pct": round(float(net / income * 100), 1) if income > 0 else 0.0,
        "owner_deposits": _money(owner_deposits),
        "owner_withdrawals": _money(owner_withdrawals),
        "internal_net": _money(internal_net),
        "voided_count": voided_count,
        "voided_value": _money(voided_value),
        "timeline": series,
        "categories": [
            {"key": k, "label_key": k, "value": _money(v)}
            for k, v in sorted(categories.items(), key=lambda kv: kv[1], reverse=True)
        ],
        "methods": [
            {"key": k, "label_key": k, "value": _money(v)}
            for k, v in sorted(methods.items(), key=lambda kv: kv[1], reverse=True)
        ],
        "rows": [row for _, _, row in capped],
        "truncated": total_rows > len(capped),
        "fetched": len(capped),
        "total": total_rows,
    }


# --------------------------------------------------------------------------- #
# invoices
# --------------------------------------------------------------------------- #
def _item_revenue(item) -> Decimal:
    if item.total_price is not None:
        return _dec(item.total_price)
    qty = _dec(item.quantity)
    return _dec(item.unit_price) * (qty if qty > 0 else Decimal("1"))


def _allocate(lines_gross: list[Decimal], invoice_total: Decimal) -> list[Decimal]:
    if not lines_gross:
        return []
    total_gross = sum(lines_gross, Decimal("0"))
    if total_gross <= 0:
        return [invoice_total] + [Decimal("0")] * (len(lines_gross) - 1)
    allocations: list[Decimal] = []
    allocated = Decimal("0")
    for index, gross in enumerate(lines_gross):
        if index == len(lines_gross) - 1:
            allocations.append(invoice_total - allocated)
        else:
            share = invoice_total * (gross / total_gross)
            allocated += share
            allocations.append(share)
    return allocations


def _invoices_section(db: Session, start: date, end: date) -> dict[str, Any]:
    start_utc, end_utc = money_bounds(start, end)
    invoices = (
        db.query(Invoice)
        .options(selectinload(Invoice.items), selectinload(Invoice.payments))
        .filter(
            Invoice.is_draft.is_(False),
            Invoice.created_at.between(start_utc, end_utc),
        )
        .all()
    )
    employee_names = {
        e.id: (e.full_name or e.display_name or f"#{e.id}")
        for e in db.query(Employee.id, Employee.full_name, Employee.display_name).all()
    }

    customers: set[str] = set()
    service_map: dict[str, dict[str, Any]] = {}
    staff_map: dict[int, dict[str, Any]] = {}
    method_totals: dict[str, Decimal] = defaultdict(Decimal)
    day_map: dict[date, dict[str, Decimal]] = {}

    count = 0
    revenue = gross_revenue = discount = tax = Decimal("0")
    product_count = product_revenue = services = Decimal("0")
    voided = 0
    voided_value = Decimal("0")

    def ensure_staff(emp_id: int) -> dict[str, Any]:
        if emp_id not in staff_map:
            staff_map[emp_id] = {
                "id": emp_id,
                "name": employee_names.get(emp_id, f"#{emp_id}"),
                "revenue": Decimal("0"),
                "services": Decimal("0"),
                "invoices": 0,
                "commission": Decimal("0"),
            }
        return staff_map[emp_id]

    for invoice in invoices:
        day = _salon_day(invoice.created_at)
        if day is None or not (start <= day <= end):
            continue
        invoice_total = _dec(invoice.total_amount)

        if invoice.is_closed:
            voided += 1
            voided_value += invoice_total
            continue

        count += 1
        revenue += invoice_total
        if invoice.customer_id is not None:
            customers.add(str(invoice.customer_id))

        items = invoice.items or []
        lines_gross = [max(Decimal("0"), _item_revenue(item)) for item in items]
        gross_total = sum(lines_gross, Decimal("0"))
        discount += _dec(invoice.discount_amount)
        tax += _dec(invoice.tax_amount)
        gross_revenue += gross_total if items else invoice_total

        day_bucket = day_map.setdefault(day, {"revenue": Decimal("0"), "count": Decimal("0")})
        day_bucket["revenue"] += invoice_total
        day_bucket["count"] += 1

        splits = [
            (p.payment_method, _dec(p.amount))
            for p in (invoice.payments or [])
            if _dec(p.amount) > 0
        ]
        if not splits:
            splits = [(invoice.payment_method or "cash", invoice_total)]
        for method, amount in splits:
            method_totals[_payment_key(method)] += amount

        performers: set[int] = set()
        if not items:
            if invoice.barber_id:
                staff = ensure_staff(invoice.barber_id)
                staff["revenue"] += invoice_total
                staff["services"] += 1
                performers.add(invoice.barber_id)
        else:
            allocations = _allocate(lines_gross, invoice_total)
            for item, allocated in zip(items, allocations):
                quantity = _dec(item.quantity)
                if quantity <= 0:
                    quantity = Decimal("1")
                has_product = bool(item.product_id) and item.product_id > 0
                has_service = bool(item.service_id) and item.service_id > 0
                if has_product and not has_service:
                    product_count += quantity
                    product_revenue += allocated
                    continue

                services += quantity
                raw_name = (item.service_name or "").strip()
                key = f"s:{item.service_id}" if item.service_id else f"n:{_normalize_name(raw_name) or 'unknown'}"
                current = service_map.setdefault(
                    key,
                    {"id": item.service_id, "name": raw_name or "خدمة", "count": Decimal("0"), "revenue": Decimal("0")},
                )
                if current["name"] == "خدمة" and raw_name:
                    current["name"] = raw_name
                current["count"] += quantity
                current["revenue"] += allocated

                performer_id = item.employee_id or invoice.barber_id
                if not performer_id or performer_id <= 0:
                    continue
                staff = ensure_staff(performer_id)
                staff["revenue"] += allocated
                staff["services"] += quantity
                staff["commission"] += _dec(item.commission_amount)
                performers.add(performer_id)

        for emp_id in performers:
            staff_map[emp_id]["invoices"] += 1

    staff_ranking = []
    for staff in staff_map.values():
        staff_ranking.append(
            {
                "id": staff["id"],
                "name": staff["name"],
                "revenue": _money(staff["revenue"]),
                "services": _num(staff["services"]),
                "invoices": staff["invoices"],
                "commission": _money(staff["commission"]),
                "avg_ticket": _money(staff["revenue"] / staff["invoices"]) if staff["invoices"] else 0.0,
            }
        )
    staff_ranking.sort(key=lambda r: r["revenue"], reverse=True)
    staff_revenue = sum(Decimal(str(r["revenue"])) for r in staff_ranking)

    return {
        "count": count,
        "revenue": _money(revenue),
        "gross_revenue": _money(gross_revenue),
        "discount": _money(discount),
        "tax": _money(tax),
        "product_count": _num(product_count),
        "product_revenue": _money(product_revenue),
        "unattributed_revenue": _money(max(Decimal("0"), revenue - staff_revenue)),
        "bridge_difference": _money(gross_revenue - discount + tax - revenue),
        "avg_ticket": _money(revenue / count) if count else 0.0,
        "customers": len(customers),
        "services": _num(services),
        "voided": voided,
        "voided_value": _money(voided_value),
        "timeline": [
            {
                "date": day.isoformat(),
                "label": _day_label(day),
                "revenue": _money(day_map.get(day, {}).get("revenue", Decimal("0"))),
                "count": int(day_map.get(day, {}).get("count", 0)),
            }
            for day in day_span(start, end)
        ],
        "service_ranking": [
            {"id": r["id"], "name": r["name"], "count": _num(r["count"]), "revenue": _money(r["revenue"])}
            for r in sorted(service_map.values(), key=lambda r: (r["count"], r["revenue"]), reverse=True)
        ],
        "staff_ranking": staff_ranking,
        "payment_methods": [
            {"key": k, "label_key": k, "value": _money(v)}
            for k, v in sorted(method_totals.items(), key=lambda kv: kv[1], reverse=True)
        ],
        "truncated": False,
        "fetched": len(invoices),
        "total": len(invoices),
    }


# --------------------------------------------------------------------------- #
# appointments
# --------------------------------------------------------------------------- #
def _appointments_section(db: Session, start: date, end: date) -> dict[str, Any]:
    rows = (
        db.query(Appointment)
        .filter(Appointment.appointment_date.between(start, end))
        .all()
    )
    hour_counts: dict[int, int] = defaultdict(int)
    status_counts: dict[str, int] = defaultdict(int)
    booked = completed = cancelled = no_show = scheduled = 0

    for appt in rows:
        booked += 1
        raw = str(appt.status or "").strip().lower()
        if raw in COMPLETED_STATUSES:
            completed += 1
        elif raw in CANCELLED_STATUSES:
            cancelled += 1
        elif raw in NO_SHOW_STATUSES:
            no_show += 1
        else:
            scheduled += 1
        status_counts[str(appt.status or "unknown")] += 1
        if appt.appointment_time is not None:
            hour_counts[appt.appointment_time.hour] += 1

    live = max(0, booked - cancelled)

    def pct(part: int, whole: int) -> float:
        return round(part / whole * 100, 1) if whole else 0.0

    return {
        "booked": booked,
        "completed": completed,
        "cancelled": cancelled,
        "no_show": no_show,
        "scheduled": scheduled,
        "completion_pct": pct(completed, booked),
        "attendance_pct": pct(completed, live),
        "cancelled_pct": pct(cancelled, booked),
        "no_show_pct": pct(no_show, booked),
        "by_hour": [
            {"hour": f"{hour:02d}:00", "count": hour_counts.get(hour, 0)} for hour in range(24)
        ],
        "by_status": [
            {"status": s, "count": c} for s, c in sorted(status_counts.items(), key=lambda kv: kv[1], reverse=True)
        ],
        "truncated": False,
    }


def _target_section(
    db: Session, start: date, end: date, invoices_section: dict[str, Any] | None
) -> dict[str, Any]:
    """Monthly revenue target progress for single-month ranges.

    ``monthly_revenue_target`` already lives on the salon settings (the
    financial dashboard reads it); the operational cockpit now surfaces
    pace against it: actual range revenue vs the target, and the share of
    the month the range covers as the expected pace.
    """
    settings = db.query(BusinessSettings).first()
    target = _dec(getattr(settings, "monthly_revenue_target", None)) if settings else Decimal("0")
    revenue = _dec(invoices_section.get("revenue")) if invoices_section else Decimal("0")
    in_single_month = start.year == end.year and start.month == end.month
    if target <= 0:
        return {
            "monthly_target": 0.0,
            "range_revenue": _money(revenue),
            "pct": None,
            "expected_pct": None,
            "pace_delta_pct": None,
            "in_single_month": in_single_month,
        }

    pct = round(float(revenue / target * 100), 1) if in_single_month else None
    expected_pct: float | None = None
    pace_delta: float | None = None
    if in_single_month:
        import calendar

        days_in_month = calendar.monthrange(start.year, start.month)[1]
        covered_end = min(end, salon_now().date()) if end >= start else end
        covered_days = max(0, (covered_end - start).days + 1) if covered_end >= start else 0
        expected_pct = round(covered_days / days_in_month * 100, 1)
        pace_delta = round(pct - expected_pct, 1) if pct is not None else None

    return {
        "monthly_target": _money(target),
        "range_revenue": _money(revenue),
        "pct": pct,
        "expected_pct": expected_pct,
        "pace_delta_pct": pace_delta,
        "in_single_month": in_single_month,
    }


# --------------------------------------------------------------------------- #
# assembly
# --------------------------------------------------------------------------- #
def build_operational_report(
    db: Session,
    from_day: date | None,
    to_day: date | None,
    *,
    compare: bool = True,
    ledger_limit: int = DEFAULT_LEDGER_LIMIT,
) -> dict[str, Any]:
    start, end = _resolve_window(from_day, to_day)
    if (end - start).days + 1 > MAX_RANGE_DAYS:
        raise OperationalRangeTooLarge(
            f"Range exceeds {MAX_RANGE_DAYS} days; request a shorter window."
        )

    failures: dict[str, bool] = {
        "cash": False,
        "invoices": False,
        "appointments": False,
        "previous_cash": False,
        "previous_invoices": False,
    }

    def safe(key: str, fn) -> Any:
        try:
            return fn()
        except Exception:
            failures[key] = True
            return None

    cash = safe("cash", lambda: _cash_section(db, start, end, ledger_limit))
    invoices = safe("invoices", lambda: _invoices_section(db, start, end))
    appointments = safe("appointments", lambda: _appointments_section(db, start, end))

    previous: dict[str, Any] | None = None
    previous_range: dict[str, str] | None = None
    if compare:
        prev_start, prev_end = previous_window(start, end)
        previous_range = {"from": prev_start.isoformat(), "to": prev_end.isoformat()}
        prev_cash = safe("previous_cash", lambda: _cash_section(db, prev_start, prev_end, 0))
        prev_invoices = safe("previous_invoices", lambda: _invoices_section(db, prev_start, prev_end))
        previous = {"cash": prev_cash, "invoices": prev_invoices}

    return {
        "range": {"from": start.isoformat(), "to": end.isoformat()},
        "previous_range": previous_range,
        "cash": cash,
        "invoices": invoices,
        "appointments": appointments,
        "previous": previous,
        "target": _target_section(db, start, end, invoices),
        "failures": failures,
    }


def build_operational_ledger(
    db: Session,
    from_day: date | None,
    to_day: date | None,
    *,
    page: int = 1,
    page_size: int = 25,
    q: str = "",
    direction: str | None = None,
) -> dict[str, Any]:
    """One page of the cash ledger, filtered on the server.

    The tab used to receive up to 6,000 movements and filter them in the
    browser. Search/direction/pagination now run here; the voided hint
    figures cover the whole filtered set, not the visible page.
    """
    start, end = _resolve_window(from_day, to_day)
    if (end - start).days + 1 > MAX_RANGE_DAYS:
        raise OperationalRangeTooLarge(
            f"Range exceeds {MAX_RANGE_DAYS} days; request a shorter window."
        )

    entries: list[tuple[date, Any, dict[str, Any]]] = []
    for tx in _cash_rows_in_window(db, start, end):
        day = _salon_day(tx.transaction_date or tx.created_at)
        if day is None or not (start <= day <= end):
            continue
        direction_value = "in" if str(tx.direction or "").lower() == "in" else "out"
        if direction in ("in", "out") and direction_value != direction:
            continue
        entries.append(
            (
                day,
                tx.created_at,
                _ledger_row(
                    tx,
                    day,
                    direction_value,
                    _type_key(tx.type),
                    _payment_key(tx.payment_method),
                    bool(tx.is_voided),
                    _dec(tx.amount),
                ),
            )
        )

    needle = (q or "").strip().lower()
    if needle:
        def _matches(row: dict[str, Any]) -> bool:
            haystack = " ".join(
                str(part)
                for part in (
                    row["note"],
                    row["type"],
                    row["type_label_key"],
                    row["method"],
                    row["method_label_key"],
                    row["date"],
                    row["reference_no"],
                    row["amount"],
                    row["direction"],
                    "voided" if row["voided"] else "",
                )
            ).lower()
            return needle in haystack

        entries = [entry for entry in entries if _matches(entry[2])]

    entries.sort(key=lambda item: (item[0].isoformat(), item[2]["_sort_stamp"]), reverse=True)
    total = len(entries)
    voided_rows = [row for _, _, row in entries if row["voided"]]
    voided_value = sum((Decimal(str(row["amount"])) for row in voided_rows), Decimal("0"))

    offset = max(0, (page - 1) * page_size)
    page_entries = entries[offset : offset + page_size]
    items = []
    for _, _, row in page_entries:
        row = dict(row)
        row.pop("_sort_stamp", None)
        items.append(row)

    return {
        "items": items,
        "total": total,
        "page": page,
        "page_size": page_size,
        "voided_count": len(voided_rows),
        "voided_value": _money(voided_value),
    }

"""Daily-rollup equivalence study (executable form).

The operational cockpit recomputes its invoice/cash sections from the raw
tables on every request. `daily_rollups` stores per-salon-day aggregates
computed under the *daily-summary* definitions. Before any part of the
cockpit is switched to the rollup, this file pins — metric by metric —
where the two truths agree to the cent and where they are definitionally
different ledgers:

Agree (safe to serve from the rollup for closed days):
  * invoices timeline revenue/day and count/day  (rollup `total_sales`
    vs operational `revenue`)
  * discount and tax window totals

Differ by design (must stay live):
  * gross sales: rollup sums the `subtotal_amount` column; operational
    re-derives line gross from invoice items. They agree only while the
    column agrees with the lines (the drift case below).
  * expenses: rollup `expenses_total` sums approved/recorded rows of the
    `expenses` ledger by business date; operational cash expenses are
    operating `cash_transactions` outflows (owner/internal excluded,
    salary-advance reversals netted). Different ledgers, different days.
  * payment methods: rollup buckets whole invoices by
    `Invoice.payment_method` (cash/card/everything-else); operational
    allocates `InvoicePayment` splits per leg.
  * staff/service/product rankings, the cash ledger, and the monthly
    target have no rollup counterpart at all.
  * range coverage: the rollup refuses spans over 92 days; the cockpit
    allows 366.

See docs/reports/rollup-equivalence-2026-12-13.md for the full study.
"""

from datetime import date, datetime, timedelta
from decimal import Decimal

import pytest

from app.core.clock import salon_day_bounds_utc, salon_now
from app.models.cash_transaction import CashTransaction
from app.models.customer import Customer
from app.models.employee import Employee
from app.models.expense import Expense
from app.models.invoice import Invoice
from app.models.invoice_item import InvoiceItem
from app.models.invoice_payment import InvoicePayment
from app.models.daily_rollup import DailyRollup
from app.models.product import Product
from app.models.service import Service
from app.services.daily_rollup import (
    list_daily_rollups,
    resolve_rollup_range,
    rollup_to_dict,
)
from app.services.operational_report import build_operational_report

NOV10 = date(2026, 11, 10)
NOV11 = date(2026, 11, 11)
NOV12 = date(2026, 11, 12)
WHEN10 = datetime(2026, 11, 10, 12, 0)
WHEN11 = datetime(2026, 11, 11, 12, 0)


def _seed_world(db):
    emp_a = Employee(
        full_name="Barber A", phone_primary="01007770001", job_title="barber",
        is_active=True, commission_rate=Decimal("10"),
    )
    emp_b = Employee(
        full_name="Barber B", phone_primary="01007770002", job_title="barber",
        is_active=True, commission_rate=Decimal("10"),
    )
    customer = Customer(first_name="Sara", last_name="Client", phone="01007770003")
    service = Service(name="Haircut")
    product = Product(name="Gel")
    db.add_all([emp_a, emp_b, customer, service, product])
    db.commit()
    for row in (emp_a, emp_b, customer, service, product):
        db.refresh(row)
    return emp_a, emp_b, customer, service, product


def _invoice(db, customer, barber, no, *, subtotal, total, discount="0", tax="0",
             method="cash", when, items=(), payments=(), **flags):
    invoice = Invoice(
        invoice_no=no,
        customer_id=customer.customer_id,
        barber_id=barber.id if barber else None,
        payment_method=method,
        subtotal_amount=Decimal(str(subtotal)),
        total_amount=Decimal(str(total)),
        discount_amount=Decimal(str(discount)),
        tax_amount=Decimal(str(tax)),
        created_at=when,
        **flags,
    )
    db.add(invoice)
    db.commit()
    db.refresh(invoice)
    for item_kwargs in items:
        db.add(InvoiceItem(invoice_id=invoice.id, quantity=1, **item_kwargs))
    for pay_method, amount in payments:
        db.add(
            InvoicePayment(
                invoice_id=invoice.id,
                payment_method=pay_method,
                amount=Decimal(str(amount)),
            )
        )
    db.commit()
    db.refresh(invoice)
    return invoice


def _cash(db, no, direction, tx_type, amount, when, **kwargs):
    db.add(
        CashTransaction(
            transaction_no=no,
            direction=direction,
            type=tx_type,
            amount=Decimal(str(amount)),
            payment_method="cash",
            transaction_date=when,
            created_at=when,
            **kwargs,
        )
    )
    db.commit()


def _seed_period(db):
    emp_a, emp_b, customer, service, product = _seed_world(db)

    # Nov 10 — split-payment service invoice, lines sum to the subtotal.
    _invoice(
        db, customer, emp_a, "INV-EQ-1", subtotal="1100", total="1000",
        discount="100", when=WHEN10,
        items=[
            dict(employee_id=emp_a.id, service_id=service.id, service_name="Haircut",
                 unit_price=Decimal("600"), total_price=Decimal("600"),
                 commission_amount=Decimal("60")),
            dict(employee_id=emp_b.id, service_id=service.id, service_name="Haircut",
                 unit_price=Decimal("500"), total_price=Decimal("500"),
                 commission_amount=Decimal("50")),
        ],
        payments=[("cash", "600"), ("card", "400")],
    )
    # Nov 10 — product-only, paid by card (no payment rows: fallback path).
    _invoice(
        db, customer, emp_a, "INV-EQ-2", subtotal="300", total="300",
        method="card", when=WHEN10,
        items=[
            dict(product_id=product.id, service_name="Gel",
                 unit_price=Decimal("300"), total_price=Decimal("300"),
                 commission_amount=Decimal("0")),
        ],
    )
    # Nov 10 — drift case: the stored subtotal disagrees with its lines.
    _invoice(
        db, customer, emp_a, "INV-EQ-3", subtotal="999", total="500", tax="25",
        when=WHEN11,
        items=[
            dict(employee_id=emp_a.id, service_id=service.id, service_name="Haircut",
                 unit_price=Decimal("500"), total_price=Decimal("500"),
                 commission_amount=Decimal("50")),
        ],
    )
    # Excluded everywhere: draft and voided never count as sales.
    _invoice(db, customer, emp_a, "INV-EQ-DRAFT", subtotal="5000", total="5000",
             when=WHEN10, is_draft=True)
    _invoice(db, customer, emp_a, "INV-EQ-VOID", subtotal="700", total="700",
             when=WHEN10, is_voided=True)

    # The expenses ledger (rollup source): approved/recorded by business
    # date only — pending and dateless rows must not enter the day total.
    for title, amount, status, business_date in [
        ("Rent share", "300", "approved", NOV10),
        ("Supplies", "120", "recorded", NOV10),
        ("Pending thing", "999", "pending_audit", NOV10),
        ("Dateless", "555", "approved", None),
    ]:
        db.add(
            Expense(
                title=title,
                amount=Decimal(amount),
                category="supplies",
                status=status,
                business_date=business_date,
            )
        )
    db.commit()

    # The cashbox ledger (operational source) for Nov 10.
    _cash(db, "TX-EQ-IN", "in", "invoice_payment", "1000", WHEN10)
    _cash(db, "TX-EQ-EXP", "out", "expense_payment", "200", WHEN10)
    _cash(db, "TX-EQ-PAY", "out", "payroll_payment", "300", WHEN10)
    _cash(db, "TX-EQ-DEP", "in", "manual_deposit", "5000", WHEN10)
    _cash(db, "TX-EQ-REV", "in", "salary_advance_reversal", "150", WHEN10)
    _cash(db, "TX-EQ-VOID", "out", "expense_payment", "999", WHEN10,
          is_voided=True, voided_at=WHEN10)


def test_rollup_matches_operational_on_the_safe_subset(db_session):
    _seed_period(db_session)

    op = build_operational_report(db_session, NOV10, NOV12, compare=False, ledger_limit=0)
    rollups = {
        row.rollup_date.isoformat(): rollup_to_dict(row)
        for row in list_daily_rollups(db_session, NOV10, NOV12)
    }
    timeline = {day["date"]: day for day in op["invoices"]["timeline"]}

    # --- Agree: per-day revenue and count (the timeline series). ----------
    for day in ("2026-11-10", "2026-11-11", "2026-11-12"):
        assert timeline[day]["revenue"] == rollups[day]["total_sales"], day
        assert timeline[day]["count"] == rollups[day]["invoice_count"], day
    assert op["invoices"]["revenue"] == sum(r["total_sales"] for r in rollups.values())

    # --- Agree: discount and tax window totals (same columns). ------------
    assert op["invoices"]["discount"] == sum(r["discounts"] for r in rollups.values())
    assert op["invoices"]["tax"] == sum(r["tax_total"] for r in rollups.values())

    # --- Gross: equal while subtotal == line sums, divergent on drift. ----
    op_nov10 = build_operational_report(
        db_session, NOV10, NOV10, compare=False, ledger_limit=0
    )
    assert op_nov10["invoices"]["gross_revenue"] == rollups["2026-11-10"]["gross_sales"]
    # The Nov 11 drift invoice: rollup trusts subtotal_amount (999),
    # operational re-derives 500 from the lines.
    assert sum(r["gross_sales"] for r in rollups.values()) == 2399.0
    assert op["invoices"]["gross_revenue"] == 1900.0

    # --- Diverge: payment methods (whole-invoice bucket vs split legs). ---
    op_methods = {m["key"]: m["value"] for m in op_nov10["invoices"]["payment_methods"]}
    assert op_methods["opRep.methods.cash"] == 600.0   # split leg only
    assert op_methods["opRep.methods.card"] == 700.0   # 400 leg + 300 fallback
    assert rollups["2026-11-10"]["cash_sales"] == 1000.0  # whole INV-EQ-1
    assert rollups["2026-11-10"]["card_sales"] == 300.0

    # --- Diverge: expenses are different ledgers. --------------------------
    assert op_nov10["cash"]["income"] == 1000.0   # owner deposit excluded
    assert op_nov10["cash"]["expenses"] == 350.0  # 200 + 300 - 150 reversal
    assert op_nov10["cash"]["net"] == 650.0
    assert op_nov10["cash"]["voided_count"] == 1
    assert rollups["2026-11-10"]["expenses_total"] == 420.0  # 300 + 120, Expense ledger
    assert rollups["2026-11-10"]["expenses_total"] != op_nov10["cash"]["expenses"]

    # --- Absent: no cash income/net, no breakdowns in a rollup row. -------
    assert "income" not in rollups["2026-11-10"]
    assert "net" not in rollups["2026-11-10"]  # `net_sales` is NOT cash net
    assert op["invoices"]["staff_ranking"]  # operational-only section
    assert op["invoices"]["service_ranking"]


def test_rollup_today_is_recomputed_on_read(db_session):
    _, _, customer, _, _ = _seed_world(db_session)
    today = salon_now().date()
    start_utc, _ = salon_day_bounds_utc(today)
    when = start_utc + timedelta(hours=6)

    def _today_sale(no, total):
        db_session.add(
            Invoice(
                invoice_no=no,
                customer_id=customer.customer_id,
                payment_method="cash",
                subtotal_amount=Decimal(str(total)),
                total_amount=Decimal(str(total)),
                created_at=when,
            )
        )
        db_session.commit()

    _today_sale("INV-EQ-T1", "111")
    first = list_daily_rollups(db_session, today, today)[0]
    assert float(first.total_sales) == 111.0

    _today_sale("INV-EQ-T2", "222")
    second = list_daily_rollups(db_session, today, today)[0]
    # Today is still trading: the stored row is a snapshot, reads recompute.
    assert float(second.total_sales) == 333.0


def test_rollup_range_cap_is_below_the_operational_span(db_session):
    with pytest.raises(ValueError):
        resolve_rollup_range("2026-01-01", "2026-12-31")

    # The cockpit's own ceiling is 366 days and accepts the same span.
    op = build_operational_report(
        db_session, date(2026, 1, 1), date(2026, 12, 31), compare=False, ledger_limit=0
    )
    assert op["range"] == {"from": "2026-01-01", "to": "2026-12-31"}


def test_operational_timeline_uses_rollup_for_closed_days(db_session):
    _seed_period(db_session)
    # A stale past-day row (written before a later same-day edit): closed
    # days must serve it — that is the linking contract — while rankings
    # stay computed live from the lines underneath.
    db_session.add(
        DailyRollup(
            rollup_date=NOV10,
            total_sales=Decimal("999999"),
            invoice_count=77,
            discounts=Decimal("12345"),
            tax_total=Decimal("66"),
        )
    )
    db_session.commit()

    op = build_operational_report(db_session, NOV10, NOV12, compare=False, ledger_limit=0)
    timeline = {day["date"]: day for day in op["invoices"]["timeline"]}

    assert timeline["2026-11-10"]["revenue"] == 999999.0
    assert timeline["2026-11-10"]["count"] == 77
    # Nov 11/12 had no stored rows: backfilled from the same live data.
    assert timeline["2026-11-11"]["revenue"] == 500.0
    assert timeline["2026-11-12"]["revenue"] == 0.0
    # Section totals follow the timeline source — KPI strip and chart agree.
    assert op["invoices"]["revenue"] == 1000499.0
    assert op["invoices"]["count"] == 78
    assert op["invoices"]["discount"] == 12345.0
    assert op["invoices"]["tax"] == 91.0
    assert op["invoices"]["avg_ticket"] == pytest.approx(1000499.0 / 78, abs=0.01)
    # Staff ranking is still the live per-line truth, untouched by the stitch.
    assert op["invoices"]["staff_ranking"]
    assert sum(s["revenue"] for s in op["invoices"]["staff_ranking"]) == pytest.approx(1500.0, abs=0.05)


def test_operational_falls_back_to_live_when_rollup_fails(db_session, monkeypatch):
    _seed_period(db_session)

    def boom(*args, **kwargs):
        raise RuntimeError("rollup down")

    monkeypatch.setattr("app.services.operational_report.list_daily_rollups", boom)
    op = build_operational_report(db_session, NOV10, NOV12, compare=False, ledger_limit=0)

    # Degradation is silent at section level: the invoices section still
    # succeeds, on fully live numbers.
    assert op["failures"]["invoices"] is False
    timeline = {day["date"]: day for day in op["invoices"]["timeline"]}
    assert timeline["2026-11-10"]["revenue"] == 1300.0
    assert op["invoices"]["revenue"] == 1800.0
    assert op["invoices"]["discount"] == 100.0
    assert op["invoices"]["tax"] == 25.0


def test_operational_today_stays_live_despite_stale_rollup_row(db_session):
    emp_a, _emp_b, customer, service, _product = _seed_world(db_session)
    today = salon_now().date()
    start_utc, _ = salon_day_bounds_utc(today)
    when = start_utc + timedelta(hours=6)
    _invoice(
        db_session, customer, emp_a, "INV-EQ-TODAY", subtotal="111", total="111",
        when=when,
        items=[
            dict(employee_id=emp_a.id, service_id=service.id, service_name="Haircut",
                 unit_price=Decimal("111"), total_price=Decimal("111"),
                 commission_amount=Decimal("11")),
        ],
    )
    db_session.add(
        DailyRollup(rollup_date=today, total_sales=Decimal("999"), invoice_count=9)
    )
    db_session.commit()

    op = build_operational_report(db_session, today, today, compare=False, ledger_limit=0)
    day = op["invoices"]["timeline"][0]
    # Today is still trading: its stored row is only a snapshot and the
    # cockpit must never serve it.
    assert day["revenue"] == 111.0
    assert day["count"] == 1
    assert op["invoices"]["revenue"] == 111.0

"""A stored rollup must not outlive the ledger it summarises.

Late voids/adjustments/expense approvals land on closed days. The read path
recomputes a day whose rollup is older than its newest money write, and a
nightly pass reconciles a bounded window.
"""

from datetime import date, datetime, timedelta
from decimal import Decimal

from app.core.clock import salon_day_bounds_utc
from app.models.customer import Customer
from app.models.daily_rollup import DailyRollup
from app.models.invoice import Invoice
from app.services.daily_rollup import (
    list_daily_rollups,
    reconcile_daily_rollups,
    refresh_daily_rollup,
)

_phone_seq = iter(range(300, 400))


def _invoice_on(db_session, day: date, total: str = "100.00", no: str = "INV-RL-1") -> Invoice:
    customer = Customer(
        first_name="Roll", last_name="Up", phone=f"01000000{next(_phone_seq):03d}"
    )
    db_session.add(customer)
    db_session.flush()
    start_utc, _ = salon_day_bounds_utc(day)
    invoice = Invoice(
        invoice_no=no,
        customer_id=customer.customer_id,
        payment_method="cash",
        subtotal_amount=Decimal(total),
        total_amount=Decimal(total),
        created_at=start_utc + timedelta(hours=2),
    )
    db_session.add(invoice)
    db_session.commit()
    db_session.refresh(invoice)
    return invoice


def test_stale_rollup_is_recomputed_on_read(db_session):
    day = date.today() - timedelta(days=3)
    db_session.add(
        DailyRollup(rollup_date=day, generated_at=datetime(2020, 1, 1, 0, 0))
    )
    db_session.commit()
    _invoice_on(db_session, day)

    rows = list_daily_rollups(db_session, day, day)

    assert Decimal(str(rows[0].total_sales)) == Decimal("100.00")
    assert rows[0].generated_at > datetime(2020, 1, 1)


def test_fresh_rollup_is_served_from_the_row(db_session):
    day = date.today() - timedelta(days=4)
    _invoice_on(db_session, day, no="INV-RL-2")
    fresh = refresh_daily_rollup(db_session, day)
    generated_at = fresh.generated_at

    rows = list_daily_rollups(db_session, day, day)

    # No money write after the row was generated: no recompute.
    assert rows[0].generated_at == generated_at
    assert Decimal(str(rows[0].total_sales)) == Decimal("100.00")


def test_reconcile_refreshes_the_window(db_session):
    day = date.today() - timedelta(days=2)
    db_session.add(
        DailyRollup(rollup_date=day, generated_at=datetime(2020, 1, 1, 0, 0))
    )
    db_session.commit()

    count = reconcile_daily_rollups(db_session, days=5)

    assert count == 5
    row = db_session.query(DailyRollup).filter_by(rollup_date=day).one()
    assert row.generated_at > datetime(2020, 1, 1)

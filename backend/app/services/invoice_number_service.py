"""Single source for daily invoice numbers (`INV-YYYYMMDD-NNNN`).

Both invoice-issuing paths — the POS manual invoice (`invoices.py`) and
issue-from-appointment (`appointments.py`) — must draw from the same atomic
per-day counter, or the two callers can hand out the same number. This module
is that one implementation; the endpoint modules keep thin `_generate_invoice_no`
aliases so their existing call sites do not change.
"""

from sqlalchemy import func
from sqlalchemy.dialects.postgresql import insert as postgresql_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from app.core.clock import salon_now
from app.models.invoice import Invoice
from app.models.invoice_counter import InvoiceCounter


def generate_invoice_no(db: Session) -> str:
    # Salon wall-clock, not the server's: the rest of the ledger (shift
    # windows, daily summary, the invoice's own `created_at`) is evaluated in
    # the salon's timezone, so a server on UTC numbered invoices under a
    # different business day than the report they belong to.
    counter_date = salon_now().date()
    today_prefix = f"INV-{counter_date:%Y%m%d}"
    existing_numbers = db.query(Invoice.invoice_no).filter(
        Invoice.invoice_no.like(f"{today_prefix}-%")
    ).all()
    last_existing = 0
    for (invoice_no,) in existing_numbers:
        try:
            last_existing = max(last_existing, int(str(invoice_no).rsplit("-", 1)[1]))
        except (TypeError, ValueError):
            continue

    dialect_name = db.get_bind().dialect.name
    if dialect_name == "sqlite":
        statement = sqlite_insert(InvoiceCounter).values(
            counter_date=counter_date,
            last_number=last_existing + 1,
        )
        statement = statement.on_conflict_do_update(
            index_elements=["counter_date"],
            set_={
                "last_number": func.max(
                    InvoiceCounter.__table__.c.last_number,
                    last_existing,
                )
                + 1
            },
        )
        db.execute(statement)
    elif dialect_name == "postgresql":
        statement = postgresql_insert(InvoiceCounter).values(
            counter_date=counter_date,
            last_number=last_existing + 1,
        )
        statement = statement.on_conflict_do_update(
            index_elements=["counter_date"],
            set_={
                "last_number": func.greatest(
                    InvoiceCounter.__table__.c.last_number,
                    last_existing,
                )
                + 1
            },
        )
        db.execute(statement)
    else:
        counter = (
            db.query(InvoiceCounter)
            .filter(InvoiceCounter.counter_date == counter_date)
            .with_for_update()
            .first()
        )
        if counter is None:
            counter = InvoiceCounter(
                counter_date=counter_date,
                last_number=last_existing,
            )
            db.add(counter)
        counter.last_number = max(counter.last_number, last_existing) + 1
        db.add(counter)

    db.flush()
    counter = (
        db.query(InvoiceCounter)
        .filter(InvoiceCounter.counter_date == counter_date)
        .first()
    )
    return f"{today_prefix}-{counter.last_number:04d}"

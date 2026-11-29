"""Evidence script for the /owner/daily-summary backend & database review.

Runs the real endpoint (`get_daily_summary`) against a scratch SQLite DB and
prints what the page would show, so every claim in the review is reproducible.
"""

import os
import sys
from datetime import date, datetime, timedelta
from decimal import Decimal
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[3] / "backend"
sys.path.insert(0, str(BACKEND))
os.chdir(BACKEND)

from stub_env import provision  # noqa: E402

SCRATCH = BACKEND / "scratch_daily_review.db"
if SCRATCH.exists():
    SCRATCH.unlink()

provision(
    {
        "DATABASE_URL": f"sqlite:///{SCRATCH.as_posix()}",
        "TESTING": "true",
        "SECRET_KEY": "review-only-secret-key-0123456789abcdef",
        "FIRST_SUPERUSER_PASSWORD": "ReviewOnly123",
        "ALLOWED_HOSTS": "localhost,127.0.0.1",
    },
    overwrite=True,
)

from zoneinfo import ZoneInfo  # noqa: E402

from sqlalchemy import create_engine  # noqa: E402
from sqlalchemy.orm import sessionmaker  # noqa: E402

from app.db.base_class import Base  # noqa: E402
import app.db.base  # noqa: F401,E402  (registers every model)
from app.models.customer import Customer  # noqa: E402
from app.models.expense import Expense  # noqa: E402
from app.models.invoice import Invoice  # noqa: E402
from app.models.pos_shift import PosShift  # noqa: E402
from app.models.user import User  # noqa: E402
from app.core import clock  # noqa: E402
from app.api.v1.endpoints.pos_shifts import get_daily_summary  # noqa: E402

engine = create_engine(
    f"sqlite:///{SCRATCH.as_posix()}", connect_args={"check_same_thread": False}
)
Base.metadata.create_all(engine)
Session = sessionmaker(autocommit=False, autoflush=False, bind=engine)
db = Session()

TODAY = date(2026, 11, 26)


def fresh():
    db.query(Expense).delete()
    db.query(Invoice).delete()
    db.query(PosShift).delete()
    db.query(Customer).delete()
    db.query(User).delete()
    db.commit()


def seed_user():
    u = User(username="owner1", full_name="Owner One", role="owner", hashed_password="x")
    db.add(u)
    db.commit()
    db.refresh(u)
    return u


def seed_customer():
    c = Customer(first_name="Sara", last_name="Test", phone="01009998888")
    db.add(c)
    db.commit()
    db.refresh(c)
    return c


def seed_invoice(customer_id, user_id, total, when, invoice_no, shift_id=None,
                 is_draft=False, is_closed=False):
    inv = Invoice(
        invoice_no=invoice_no,
        customer_id=customer_id,
        payment_method="cash",
        subtotal_amount=Decimal(str(total)),
        total_amount=Decimal(str(total)),
        created_by_user_id=user_id,
        shift_id=shift_id,
        is_draft=is_draft,
        is_closed=is_closed,
        created_at=when,
    )
    db.add(inv)
    db.commit()
    db.refresh(inv)
    return inv


def seed_shift(user_id, opened, closed, total_sales=0, invoice_count=0, status="closed"):
    s = PosShift(
        user_id=user_id,
        status=status,
        opened_at=opened,
        closed_at=closed,
        total_sales=Decimal(str(total_sales)),
        invoice_count=invoice_count,
    )
    db.add(s)
    db.commit()
    db.refresh(s)
    return s


def seed_expense(user_id, amount, business_date, status="approved", method="cash"):
    e = Expense(
        title="م",
        amount=float(amount),
        category="تشغيل",
        description="test",
        status=status,
        payment_method=method,
        expense_date=business_date,
        created_at=business_date,
        created_by_user_id=user_id,
    )
    db.add(e)
    db.commit()
    db.refresh(e)
    return e


def report(label, owner, target=TODAY):
    res = get_daily_summary(date_str=target.isoformat(), db=db, current_user=owner)
    data = res.model_dump() if hasattr(res, "model_dump") else res
    shifts = data["shifts"]
    summary = data["summary"]
    # The frontend rule: revenue = sum of shift rows when shifts exist.
    shift_sum = sum(float(s["total_sales"] or 0) for s in shifts)
    page_revenue = shift_sum if shifts else float(summary["total_sales"])
    print(f"\n--- {label} ---")
    print(f"  summary.total_sales (ledger) = {summary['total_sales']}")
    print(f"  summary.invoice_count         = {summary['invoice_count']}")
    print(f"  summary.total_expenses        = {summary['total_expenses']}")
    print(f"  shifts rows                   = {[(s['id'], s['total_sales'], s['invoice_count']) for s in shifts]}")
    print(f"  >>> revenue the PAGE shows    = {page_revenue}")
    print(f"  >>> invoice count the PAGE shows = {summary['invoice_count']}")
    print(f"  >>> avg ticket the PAGE shows = {page_revenue / summary['invoice_count'] if summary['invoice_count'] else 0}")
    # cash vs non-cash split the page computes from ALL listed rows
    cash = sum(float(e["amount"]) for e in data["expenses"] if (e.get("payment_method") or "cash").lower() == "cash")
    non_cash = sum(float(e["amount"]) for e in data["expenses"] if (e.get("payment_method") or "cash").lower() != "cash")
    print(f"  >>> page cash KPI = {cash} | page non-cash KPI = {non_cash} | page expenses total KPI = {summary['total_expenses']}")
    return data


print("=" * 78)
print("A) expense_date business-date vs the UTC window the endpoint filters on")
print("=" * 78)
business_midnight = datetime(2026, 11, 26, 0, 0, 0)  # what the frontend sends
for tz_name in ("Africa/Cairo", "America/New_York", "Asia/Dubai"):
    clock.salon_timezone = lambda _n=tz_name: ZoneInfo(_n)
    start, end = clock.salon_day_bounds_utc(TODAY)
    inside = start <= business_midnight <= end
    print(f"\n  tz={tz_name}")
    print(f"    UTC window for salon day {TODAY}: [{start}, {end}]")
    print(f"    expense_date row stored as      : {business_midnight}  (business date, local midnight)")
    print(f"    included in the {TODAY} report? : {inside}")

clock.salon_timezone = lambda: ZoneInfo("Africa/Cairo")

print()
print("=" * 78)
print("B) the same expense, end to end, in Cairo (works) and New York (wrong day)")
print("=" * 78)
for tz_name in ("Africa/Cairo", "America/New_York"):
    clock.salon_timezone = lambda _n=tz_name: ZoneInfo(_n)
    fresh()
    owner = seed_user()
    seed_customer()
    seed_expense(owner.id, 100, datetime(2026, 11, 26, 0, 0, 0), status="approved")
    d26 = report(f"tz={tz_name} -> report of 2026-11-26", owner, date(2026, 11, 26))
    d25 = report(f"tz={tz_name} -> report of 2026-11-25", owner, date(2026, 11, 25))

clock.salon_timezone = lambda: ZoneInfo("Africa/Cairo")

print()
print("=" * 78)
print("C) voided invoice after the shift closed (ledger vs shift rows)")
print("=" * 78)
fresh()
owner = seed_user()
cust = seed_customer()
inv = seed_invoice(cust.customer_id, owner.id, 100, datetime(2026, 11, 26, 12, 0), "INV-VOID-1")
shift = seed_shift(owner.id, datetime(2026, 11, 26, 10, 0), datetime(2026, 11, 26, 20, 0),
                   total_sales=100, invoice_count=1)
inv.shift_id = shift.id
db.commit()
inv.is_closed = True  # voided by the owner after close
db.commit()
report("voided invoice, closed shift", owner)

print()
print("=" * 78)
print("D) invoice raised with no shift (walk-in after close) -> revenue can read 0")
print("=" * 78)
fresh()
owner = seed_user()
cust = seed_customer()
seed_shift(owner.id, datetime(2026, 11, 26, 10, 0), datetime(2026, 11, 26, 14, 0),
           total_sales=0, invoice_count=0)
seed_invoice(cust.customer_id, owner.id, 200, datetime(2026, 11, 26, 15, 0), "INV-NOSHIFT-1")
report("invoice outside every shift window", owner)

print()
print("=" * 78)
print("E) pending expense inflates the page's cash KPI above the expenses total")
print("=" * 78)
fresh()
owner = seed_user()
seed_expense(owner.id, 100, datetime(2026, 11, 26, 0, 0, 0), status="approved", method="cash")
seed_expense(owner.id, 500, datetime(2026, 11, 26, 0, 0, 0), status="pending_audit", method="cash")
report("approved 100 cash + pending 500 cash", owner)

print()
print("=" * 78)
print("F) open shift that started yesterday is missing from today's report")
print("=" * 78)
fresh()
owner = seed_user()
cust = seed_customer()
seed_shift(owner.id, datetime(2026, 11, 25, 22, 0), None, status="open")
seed_invoice(cust.customer_id, owner.id, 300, datetime(2026, 11, 26, 2, 0), "INV-OPEN-1")
report("open shift opened 2026-11-25 22:00, invoice on 2026-11-26 02:00", owner)

print()
print("=" * 78)
print("G) query shape / cost of the endpoint")
print("=" * 78)
from sqlalchemy import event  # noqa: E402

counter = {"n": 0}
statements = []


@event.listens_for(engine, "before_cursor_execute")
def _count(conn, cursor, statement, parameters, context, executemany):
    counter["n"] += 1
    statements.append((counter["n"], statement.split("\n")[0][:150]))


fresh()
owner = seed_user()
cust = seed_customer()
for i in range(30):
    seed_invoice(cust.customer_id, owner.id, 10 + i, datetime(2026, 11, 26, 9 + i // 6, i % 6), f"INV-BULK-{i}")
for i in range(12):
    seed_expense(owner.id, 10 + i, datetime(2026, 11, 26, 0, 0, 0))
seed_shift(owner.id, datetime(2026, 11, 26, 8, 0), datetime(2026, 11, 26, 21, 0),
           total_sales=500, invoice_count=30)
counter["n"] = 0
statements.clear()
report("30 invoices / 12 expenses / 1 shift", owner)
print(f"\n  SQL statements executed by the endpoint: {counter['n']}")
for n, s in statements:
    print(f"   {n:>2}. {s}")

db.close()
engine.dispose()
if SCRATCH.exists():
    SCRATCH.unlink()
print("\nDONE")

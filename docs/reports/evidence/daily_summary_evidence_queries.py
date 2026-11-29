"""Second evidence pass: N+1 on the expenses list + index usage of the three
queries the daily-summary runs, measured on the real backup database."""

import os
import sqlite3
import sys
from datetime import date, datetime
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[3] / "backend"
REPO = BACKEND.parent
sys.path.insert(0, str(BACKEND))
os.chdir(BACKEND)

from stub_env import provision  # noqa: E402

SCRATCH = BACKEND / "scratch_daily_review2.db"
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

from sqlalchemy import create_engine, event  # noqa: E402
from sqlalchemy.orm import sessionmaker  # noqa: E402

from app.db.base_class import Base  # noqa: E402
import app.db.base  # noqa: F401,E402
from app.models.customer import Customer  # noqa: E402
from app.models.expense import Expense  # noqa: E402
from app.models.invoice import Invoice  # noqa: E402
from app.models.pos_shift import PosShift  # noqa: E402
from app.models.user import User  # noqa: E402
from app.api.v1.endpoints.pos_shifts import get_daily_summary  # noqa: E402

engine = create_engine(
    f"sqlite:///{SCRATCH.as_posix()}", connect_args={"check_same_thread": False}
)
Base.metadata.create_all(engine)
Session = sessionmaker(autocommit=False, autoflush=False, bind=engine)
db = Session()

TODAY = date(2026, 11, 26)

u = User(username="owner1", full_name="Owner One", role="owner", hashed_password="x")
db.add(u)
db.commit()
db.refresh(u)
c = Customer(first_name="Sara", last_name="Test", phone="01009998888")
db.add(c)
db.commit()
db.refresh(c)

for i in range(20):
    db.add(
        Expense(
            title=f"e{i}",
            amount=10 + i,
            category="تشغيل",
            description="x",
            status="approved",
            payment_method="cash",
            expense_date=datetime(2026, 11, 26, 0, 0, 0),
            created_at=datetime(2026, 11, 26, 0, 0, 0),
            created_by_user_id=u.id,
        )
    )
for i in range(5):
    db.add(
        Invoice(
            invoice_no=f"INV-N1-{i}",
            customer_id=c.customer_id,
            payment_method="cash",
            subtotal_amount=100,
            total_amount=100,
            created_by_user_id=u.id,
            created_at=datetime(2026, 11, 26, 12, 0, 0),
        )
    )
db.commit()

print("=" * 78)
print("H) N+1: the expenses list resolves `created_by_user` one query per row")
print("=" * 78)

counter = {"n": 0}
seen = []


@event.listens_for(engine, "before_cursor_execute")
def _count(conn, cursor, statement, parameters, context, executemany):
    counter["n"] += 1
    seen.append(statement.split("\n")[0][:90])


# A brand-new session: nothing in the identity map, exactly like a real request.
fresh_db = Session()
counter["n"] = 0
seen.clear()
get_daily_summary(date_str=TODAY.isoformat(), db=fresh_db, current_user=u)
print(f"  SQL statements for a request with 20 expenses: {counter['n']}")
for i, s in enumerate(seen, 1):
    print(f"   {i:>2}. {s}")
fresh_db.close()

print()
print("=" * 78)
print("I) index usage of the three queries, on the REAL backup database")
print("=" * 78)
backup = REPO / "backend" / "backups" / "salon_pro_pre_unique_ref_20261121_213909.db"
conn = sqlite3.connect(backup)
cur = conn.cursor()
start, end = "2026-11-25 22:00:00.000000", "2026-11-26 21:59:59.999999"
queries = {
    "shifts": (
        "SELECT pos_shifts.* FROM pos_shifts WHERE pos_shifts.opened_at >= ? AND pos_shifts.opened_at <= ?",
        (start, end),
    ),
    "expenses": (
        "SELECT expenses.* FROM expenses WHERE expenses.expense_date >= ? AND expenses.expense_date <= ?",
        (start, end),
    ),
    "invoices": (
        "SELECT invoices.* FROM invoices WHERE invoices.created_at >= ? AND invoices.created_at <= ? "
        "AND invoices.is_draft = 0 AND invoices.is_closed = 0",
        (start, end),
    ),
}
for name, (sql, params) in queries.items():
    print(f"\n  [{name}]")
    for row in cur.execute("EXPLAIN QUERY PLAN " + sql, params):
        print("   ", row[-1])
conn.close()

db.close()
engine.dispose()
if SCRATCH.exists():
    SCRATCH.unlink()
print("\nDONE")

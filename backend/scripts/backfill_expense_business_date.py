"""Backfill `business_date` for expenses written before the column carried it.

Context
-------
`Expense.business_date` is the calendar day a row belongs to, and it is what
every report filters on. Rows written before the column was populated hold
NULL — and a NULL never satisfies `business_date >= day`, so those expenses
disappeared from the ledger's totals, the summary and the trend chart while
still being visible in the expense list (which filters on the UTC moment as a
fallback). The financial reports page therefore under-reported them.

What this script does
---------------------
1. Finds expenses with `business_date IS NULL` that carry a usable moment
   (`expense_date`, else `created_at`).
2. With no flags: DRY RUN — prints what would be written, changes nothing.
3. With --apply: sets `business_date` to the *salon's* calendar day of that
   moment, in a single transaction, and records an `audit_logs` entry.

Usage
-----
    cd backend
    .venv/Scripts/python.exe scripts/backfill_expense_business_date.py
    .venv/Scripts/python.exe scripts/backfill_expense_business_date.py --apply
"""

from __future__ import annotations

import argparse

from sqlalchemy import func

from app.core.audit import audit_log
from app.core.clock import utc_to_salon_naive
from app.db.session import SessionLocal

# Import the whole model registry so every mapper is configured before use:
# SQLAlchemy resolves backrefs across models, and importing a single model in
# isolation leaves the other mappers' relationships unresolved ("expression
# 'Employee' failed to locate a name").
import app.db.base  # noqa: F401  (side-effect import: registers all models)
from app.models.expense import Expense


def backfill(db, *, apply: bool) -> int:
    rows = (
        db.query(Expense)
        .filter(Expense.business_date.is_(None))
        .order_by(Expense.id)
        .all()
    )
    if not rows:
        print("Nothing to backfill: every expense already carries business_date.")
        return 0

    planned = []
    for expense in rows:
        moment = expense.expense_date or expense.created_at
        if moment is None:
            print(f"  skip #{expense.id}: no expense_date and no created_at")
            continue
        planned.append((expense, utc_to_salon_naive(moment).date()))

    print(f"Expenses with business_date = NULL: {len(rows)} (writable: {len(planned)})")
    for expense, day in planned[:20]:
        print(f"  #{expense.id}: {expense.title!r} -> {day.isoformat()}")
    if len(planned) > 20:
        print(f"  … and {len(planned) - 20} more")

    if not apply:
        print("DRY RUN — nothing written. Re-run with --apply to persist.")
        return len(planned)

    for expense, day in planned:
        expense.business_date = day
    db.flush()
    audit_log(
        db,
        user_id=None,
        action="backfill",
        entity_type="expense",
        description=(
            f"Backfilled business_date for {len(planned)} expenses "
            "(script: backfill_expense_business_date.py)"
        ),
    )
    db.commit()
    print(f"Applied: {len(planned)} expenses now carry business_date.")
    return len(planned)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Persist the backfill. Without it the script only reports.",
    )
    args = parser.parse_args()

    db = SessionLocal()
    try:
        backfill(db, apply=args.apply)
        remaining = (
            db.query(func.count(Expense.id))
            .filter(Expense.business_date.is_(None), Expense.expense_date.isnot(None))
            .scalar()
        )
        if remaining:
            print(f"Still unresolved: {remaining}")
    finally:
        db.close()


if __name__ == "__main__":
    main()
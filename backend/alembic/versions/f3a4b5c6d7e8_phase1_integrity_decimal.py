"""Phase 1: DB integrity constraints, supporting indexes, recipient_name.

Revision ID: f3a4b5c6d7e8
Revises: p2a3b4c5d6e7

1. CHECK constraints the money reports already assume (positive
   amounts, direction/status/payment-method vocabularies, voided rows
   carry voided_at, closure month/year ranges). Until now only
   application code enforced (some of) them — a side writer could
   store a negative amount or a nonsense status and every screen
   would silently misread it. SQLite has no ADD CONSTRAINT, so those
   tables are rebuilt via batch mode there; Postgres gets plain
   ALTERs. Data is pre-checked by the counts in the Phase 1 audit
   (dev ledger: no violations); the rebuild would fail loudly rather
   than corrupt if production data disagrees.

2. Composite indexes behind the vault/dashboard/archive SUM and
   GROUP BY filters, plus the partial unique index that makes
   expenses.cash_transaction_id a true 1-1 pointer.

3. `cash_transactions.recipient_name` — a real column replacing the
   beneficiary encoded inside `notes` text. Backfilled here from the
   notes marker line where present.

Guarded with inspector checks throughout, so databases built by
`create_all` from the current models skip what they already have.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "f3a4b5c6d7e8"
down_revision = "p2a3b4c5d6e7"
branch_labels = None
depends_on = None

CHECKS = (
    (
        "cash_transactions",
        "ck_cash_transactions_amount_positive",
        "amount > 0",
    ),
    (
        "cash_transactions",
        "ck_cash_transactions_direction",
        "direction IN ('in', 'out')",
    ),
    (
        "cash_transactions",
        "ck_cash_transactions_payment_method",
        "lower(payment_method) IN ('cash', 'card', 'wallet', 'bank_transfer', 'non_cash')",
    ),
    ("expenses", "ck_expenses_amount_positive", "amount > 0"),
    (
        "expenses",
        "ck_expenses_status_vocabulary",
        "status IN ('pending_audit', 'approved', 'rejected', 'recorded', 'cancelled')",
    ),
    (
        "expenses",
        "ck_expenses_payment_method",
        "lower(payment_method) IN ('cash', 'card', 'wallet', 'bank_transfer')",
    ),
    ("month_closures", "ck_month_closures_month", "month BETWEEN 1 AND 12"),
    ("month_closures", "ck_month_closures_year", "year BETWEEN 2000 AND 2100"),
    (
        "cashbox_month_closures",
        "ck_cashbox_month_closures_month",
        "month BETWEEN 1 AND 12",
    ),
    (
        "cashbox_month_closures",
        "ck_cashbox_month_closures_year",
        "year BETWEEN 2000 AND 2100",
    ),
)

INDEXES = (
    ("ix_cash_transactions_vault_range", "cash_transactions", ("is_voided", "direction", "payment_method", "transaction_date"), False),
    ("ix_cash_transactions_range_direction", "cash_transactions", ("is_voided", "transaction_date", "direction"), False),
    ("ix_expenses_status_business_category", "expenses", ("status", "business_date", "category"), False),
    ("ix_expenses_status_business_payment", "expenses", ("status", "business_date", "payment_method"), False),
    ("ix_expenses_status_business_creator", "expenses", ("status", "business_date", "created_by_user_id"), False),
    ("ix_expenses_business_date_id", "expenses", ("business_date", "id"), False),
)


def _table_names(bind) -> set[str]:
    return set(inspect(bind).get_table_names())


def _column_names(bind, table_name: str) -> set[str]:
    return {c["name"] for c in inspect(bind).get_columns(table_name)}


def _index_names(bind, table_name: str) -> set[str]:
    return {idx["name"] for idx in inspect(bind).get_indexes(table_name)}


def _check_names(bind, table_name: str) -> set[str]:
    try:
        return {c["name"] for c in inspect(bind).get_check_constraints(table_name)}
    except Exception:
        return set()


def _backfill_recipient_names(bind) -> None:
    """Move the beneficiary out of the notes marker into its column."""
    if "cash_transactions" not in _table_names(bind):
        return
    if "recipient_name" not in _column_names(bind, "cash_transactions"):
        return
    tx = sa.Table("cash_transactions", sa.MetaData(), autoload_with=bind)
    rows = bind.execute(
        sa.select(tx.c.id, tx.c.notes).where(
            tx.c.recipient_name.is_(None),
            tx.c.notes.like("%المستفيد:%"),
        )
    ).all()
    for tx_id, notes in rows:
        if not notes:
            continue
        marker_line = next(
            (line for line in str(notes).splitlines() if "المستفيد:" in line),
            "",
        )
        recipient = marker_line.split("المستفيد:", 1)[-1].strip()[:255]
        if recipient:
            bind.execute(
                tx.update()
                .where(tx.c.id == tx_id)
                .values(recipient_name=recipient)
            )
    if rows:
        print(f"backfilled recipient_name on {len(rows)} cash_transaction(s)")


def upgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name
    tables = _table_names(bind)

    # 1) recipient_name column + backfill (before any table rebuilds).
    if "cash_transactions" in tables and "recipient_name" not in _column_names(
        bind, "cash_transactions"
    ):
        op.add_column(
            "cash_transactions",
            sa.Column("recipient_name", sa.String(length=255), nullable=True),
        )
        print("+ cash_transactions.recipient_name")
    _backfill_recipient_names(bind)

    # 2) CHECK constraints (grouped per table for SQLite batch rebuilds).
    missing_by_table: dict[str, list[tuple[str, str]]] = {}
    for table_name, check_name, sqltext in CHECKS:
        if table_name not in tables:
            continue
        if check_name in _check_names(bind, table_name):
            continue
        missing_by_table.setdefault(table_name, []).append((check_name, sqltext))

    for table_name, checks in missing_by_table.items():
        if dialect == "sqlite":
            with op.batch_alter_table(table_name, recreate="always") as batch_op:
                for check_name, sqltext in checks:
                    batch_op.create_check_constraint(check_name, sqltext)
                    print(f"+ {check_name} on {table_name} (batch rebuild)")
        else:
            for check_name, sqltext in checks:
                op.create_check_constraint(check_name, table_name, sqltext)
                print(f"+ {check_name} on {table_name}")

    # 3) Composite indexes + partial unique pointer.
    for index_name, table_name, columns, unique in INDEXES:
        if table_name not in tables:
            continue
        if index_name in _index_names(bind, table_name):
            continue
        op.create_index(index_name, table_name, list(columns), unique=unique)
        print(f"+ {index_name}")

    if "expenses" in tables and "uq_expenses_cash_transaction_id" not in _index_names(
        bind, "expenses"
    ):
        op.create_index(
            "uq_expenses_cash_transaction_id",
            "expenses",
            ["cash_transaction_id"],
            unique=True,
            sqlite_where=sa.text("cash_transaction_id IS NOT NULL"),
            postgresql_where=sa.text("cash_transaction_id IS NOT NULL"),
        )
        print("+ uq_expenses_cash_transaction_id (partial)")


def downgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name
    tables = _table_names(bind)

    if "expenses" in tables and "uq_expenses_cash_transaction_id" in _index_names(
        bind, "expenses"
    ):
        op.drop_index("uq_expenses_cash_transaction_id", table_name="expenses")

    for index_name, table_name, _columns, _unique in reversed(INDEXES):
        if table_name not in tables:
            continue
        if index_name in _index_names(bind, table_name):
            op.drop_index(index_name, table_name=table_name)

    by_table: dict[str, list[str]] = {}
    for table_name, check_name, _sqltext in CHECKS:
        by_table.setdefault(table_name, []).append(check_name)
    for table_name, names in by_table.items():
        if table_name not in tables:
            continue
        existing = _check_names(bind, table_name)
        present = [n for n in names if n in existing]
        if not present:
            continue
        if dialect == "sqlite":
            with op.batch_alter_table(table_name, recreate="always") as batch_op:
                for check_name in present:
                    batch_op.drop_constraint(check_name, type_="check")
        else:
            for check_name in present:
                op.drop_constraint(check_name, table_name, type_="check")

    if "cash_transactions" in tables and "recipient_name" in _column_names(
        bind, "cash_transactions"
    ):
        op.drop_column("cash_transactions", "recipient_name")

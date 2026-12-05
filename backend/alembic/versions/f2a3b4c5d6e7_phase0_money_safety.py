"""Phase 0 money safety: vault accounts + idempotency keys.

Revision ID: f2a3b4c5d6e7
Revises: 7c1d9e2a4b6f, p0a1b2c3d4e6

Two heads existed (7c1d9e2a4b6f and the p0a1b2c3d4e5→e6 chain); this
revision merges them (`down_revision` tuple) and adds, in one step:

1. `cashbox_accounts` — one row per payment-method vault holding its
   cached balance. Every cash movement now locks its vault row before
   reading/writing the balance, so concurrent withdrawals serialise
   instead of both passing the overdraft check against the same
   pre-balance (the old `balance_after` race). Seeded here from the
   ledger sums per method; the app's lock helper also seeds lazily on
   first use, so an unseeded vault is still correct.
2. `idempotency_key` on `cash_transactions` and `expenses`, unique per
   creator — a retried create replays the original row instead of
   booking the money twice. Existing rows are all NULL and NULLs are
   distinct in a unique index, so history cannot collide.

Guarded with inspector checks: a database built by `create_all` from
the current models already has the table/columns/indexes and skips
each step.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "f2a3b4c5d6e7"
down_revision = ("7c1d9e2a4b6f", "p0a1b2c3d4e6")
branch_labels = None
depends_on = None

KNOWN_METHODS = ("cash", "card", "bank_transfer", "wallet")


def _table_names(bind) -> set[str]:
    return set(inspect(bind).get_table_names())


def _column_names(bind, table_name: str) -> set[str]:
    return {c["name"] for c in inspect(bind).get_columns(table_name)}


def _index_names(bind, table_name: str) -> set[str]:
    return {idx["name"] for idx in inspect(bind).get_indexes(table_name)}


def _seed_accounts(bind) -> None:
    """Seed one cashbox_accounts row per vault from the ledger sums."""
    if "cash_transactions" not in _table_names(bind):
        return
    tx = sa.Table("cash_transactions", sa.MetaData(), autoload_with=bind)
    methods = set(KNOWN_METHODS)
    distinct = (
        bind.execute(sa.select(tx.c.payment_method).distinct())
        .scalars()
        .all()
    )
    methods.update(m for m in distinct if m)
    accounts = sa.Table("cashbox_accounts", sa.MetaData(), autoload_with=bind)
    for method in sorted(methods):
        exists = bind.execute(
            sa.select(accounts.c.id).where(accounts.c.payment_method == method)
        ).first()
        if exists is not None:
            continue
        balance = bind.execute(
            sa.select(
                sa.func.coalesce(
                    sa.func.sum(
                        sa.case(
                            (tx.c.direction == "in", tx.c.amount),
                            else_=-tx.c.amount,
                        )
                    ),
                    0,
                )
            ).where(
                tx.c.is_voided.is_(False),
                tx.c.payment_method == method,
            )
        ).scalar()
        bind.execute(
            accounts.insert().values(
                payment_method=method,
                balance=balance or 0,
            )
        )
    print(f"seeded cashbox_accounts for {len(methods)} vault(s)")


def upgrade() -> None:
    bind = op.get_bind()
    tables = _table_names(bind)

    if "cashbox_accounts" not in tables:
        op.create_table(
            "cashbox_accounts",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("payment_method", sa.String(length=50), nullable=False),
            sa.Column("balance", sa.Numeric(14, 2), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint("payment_method"),
        )
        op.create_index(
            "ix_cashbox_accounts_payment_method",
            "cashbox_accounts",
            ["payment_method"],
        )
        print("+ cashbox_accounts")
    _seed_accounts(bind)

    for table_name, index_name in (
        ("cash_transactions", "uq_cash_transactions_creator_idempotency_key"),
        ("expenses", "uq_expenses_creator_idempotency_key"),
    ):
        if table_name not in _table_names(bind):
            continue
        if "idempotency_key" not in _column_names(bind, table_name):
            op.add_column(
                table_name,
                sa.Column("idempotency_key", sa.String(length=100), nullable=True),
            )
            print(f"+ {table_name}.idempotency_key")
        if index_name not in _index_names(bind, table_name):
            op.create_index(
                index_name,
                table_name,
                ["created_by_user_id", "idempotency_key"],
                unique=True,
            )
            print(f"+ {index_name}")


def downgrade() -> None:
    bind = op.get_bind()
    tables = _table_names(bind)
    for table_name, index_name in (
        ("expenses", "uq_expenses_creator_idempotency_key"),
        ("cash_transactions", "uq_cash_transactions_creator_idempotency_key"),
    ):
        if table_name not in tables:
            continue
        if index_name in _index_names(bind, table_name):
            op.drop_index(index_name, table_name=table_name)
        if "idempotency_key" in _column_names(bind, table_name):
            op.drop_column(table_name, "idempotency_key")
    if "cashbox_accounts" in _table_names(bind):
        op.drop_table("cashbox_accounts")

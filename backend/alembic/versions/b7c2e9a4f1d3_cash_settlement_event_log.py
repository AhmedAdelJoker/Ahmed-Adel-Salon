"""Drawer settlement as an append-only event log (settled/approved/reopened).

Drops the (shift_id, action) unique constraint that made a settled shift
immutable forever, adds variance_reason, CHECK constraints, a partial
unique index on the correction movement, and backfills `settled` audit
rows for shifts that were counted before settlement audits existed.

Downgrade caveat: re-adding the unique constraint fails while a shift has
more than one event of the same action (i.e. after any reopen/resettle) —
delete the extra events first if a downgrade is ever truly needed.

Revision ID: b7c2e9a4f1d3
Revises: phase7fin20261
Create Date: 2026-12-13
"""

from datetime import datetime
from decimal import Decimal

import sqlalchemy as sa
from alembic import op

revision = "b7c2e9a4f1d3"
down_revision = "phase7fin20261"
branch_labels = None
depends_on = None

TABLE = "cash_settlement_audits"
UNIQUE_NAME = "uq_cash_settlement_audit_shift_action"
ACTION_CHECK = "action IN ('settled', 'approved', 'reopened')"
# Half-cent tolerance: NUMERIC columns are REAL on SQLite, where
# 500.0 - 499.99 is not exactly 0.01 in binary floating point.
VARIANCE_CHECK = "ABS(expected_closing_cash - actual_closing_cash - variance) < 0.005"


def _rebuild_without_unique(bind) -> None:
    """SQLite reflects the old unique as an unnamed autoindex that batch
    operations cannot drop by name; rebuild the table without it."""
    op.create_table(
        "cash_settlement_audits_new",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("shift_id", sa.Integer(), nullable=False),
        sa.Column("action", sa.String(length=20), nullable=False),
        sa.Column("expected_closing_cash", sa.Numeric(precision=10, scale=2), nullable=False),
        sa.Column("actual_closing_cash", sa.Numeric(precision=10, scale=2), nullable=False),
        sa.Column("variance", sa.Numeric(precision=10, scale=2), nullable=False),
        sa.Column("variance_reason", sa.String(length=40), nullable=True),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("correction_transaction_id", sa.Integer(), nullable=True),
        sa.Column("created_by_user_id", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint(ACTION_CHECK, name="ck_cash_settlement_audits_action"),
        sa.CheckConstraint(VARIANCE_CHECK, name="ck_cash_settlement_audits_variance_consistent"),
        sa.ForeignKeyConstraint(["shift_id"], ["pos_shifts.id"]),
        sa.ForeignKeyConstraint(["correction_transaction_id"], ["cash_transactions.id"]),
        sa.ForeignKeyConstraint(["created_by_user_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    bind.execute(
        sa.text(
            "INSERT INTO cash_settlement_audits_new "
            "(id, shift_id, action, expected_closing_cash, actual_closing_cash, "
            "variance, variance_reason, note, correction_transaction_id, "
            "created_by_user_id, created_at) "
            "SELECT id, shift_id, action, expected_closing_cash, actual_closing_cash, "
            "variance, variance_reason, note, correction_transaction_id, "
            "created_by_user_id, created_at "
            "FROM cash_settlement_audits"
        )
    )
    op.drop_table("cash_settlement_audits")
    op.rename_table("cash_settlement_audits_new", "cash_settlement_audits")


def _ensure_indexes(bind) -> None:
    inspector = sa.inspect(bind)
    indexes = {ix["name"] for ix in inspector.get_indexes(TABLE)}
    if "ix_cash_settlement_audits_id" not in indexes:
        op.create_index("ix_cash_settlement_audits_id", TABLE, ["id"])
    if "ix_cash_settlement_audits_shift_created" not in indexes:
        op.create_index(
            "ix_cash_settlement_audits_shift_created",
            TABLE,
            ["shift_id", "created_at", "id"],
        )
    if "ix_cash_settlement_audits_correction_unique" not in indexes:
        op.create_index(
            "ix_cash_settlement_audits_correction_unique",
            TABLE,
            ["correction_transaction_id"],
            unique=True,
            sqlite_where=sa.text("correction_transaction_id IS NOT NULL"),
            postgresql_where=sa.text("correction_transaction_id IS NOT NULL"),
        )


def _backfill_legacy_settlements(bind) -> None:
    """Counted shifts predating settlement audits get a `settled` row built
    from the shift's own snapshot columns (no fabricated correction link)."""
    rows = bind.execute(
        sa.text(
            "SELECT s.id AS shift_id, s.expected_closing_cash AS expected, "
            "s.actual_closing_cash AS actual, "
            "COALESCE(s.closed_by_user_id, s.user_id) AS actor_id, "
            "s.closed_at AS closed_at "
            "FROM pos_shifts s "
            "WHERE s.status = 'closed' AND s.actual_closing_cash IS NOT NULL "
            "AND NOT EXISTS (SELECT 1 FROM cash_settlement_audits a "
            "WHERE a.shift_id = s.id AND a.action = 'settled')"
        )
    ).mappings().all()
    for row in rows:
        expected = Decimal(str(row["expected"] or 0)).quantize(Decimal("0.01"))
        actual = Decimal(str(row["actual"])).quantize(Decimal("0.01"))
        bind.execute(
            sa.text(
                "INSERT INTO cash_settlement_audits "
                "(shift_id, action, expected_closing_cash, actual_closing_cash, "
                "variance, variance_reason, note, correction_transaction_id, "
                "created_by_user_id, created_at) "
                "VALUES (:shift_id, 'settled', :expected, :actual, :variance, "
                "NULL, NULL, NULL, :actor_id, :created_at)"
            ),
            {
                "shift_id": row["shift_id"],
                # sqlite3 cannot bind Decimal parameters on raw text() SQL.
                "expected": float(expected),
                "actual": float(actual),
                "variance": float(expected - actual),
                "actor_id": row["actor_id"],
                "created_at": row["closed_at"] or datetime.now(),
            },
        )


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not inspector.has_table(TABLE):
        return

    columns = {c["name"] for c in inspector.get_columns(TABLE)}
    if "variance_reason" not in columns:
        op.add_column(TABLE, sa.Column("variance_reason", sa.String(length=40), nullable=True))

    indexes = {ix["name"] for ix in inspector.get_indexes(TABLE)}
    uniques = {uc["name"] for uc in inspector.get_unique_constraints(TABLE)}

    if UNIQUE_NAME in uniques:
        with op.batch_alter_table(TABLE) as batch_op:
            batch_op.drop_constraint(UNIQUE_NAME, type_="unique")
            batch_op.create_check_constraint(
                "ck_cash_settlement_audits_action", ACTION_CHECK
            )
            batch_op.create_check_constraint(
                "ck_cash_settlement_audits_variance_consistent", VARIANCE_CHECK
            )
    elif UNIQUE_NAME in indexes:
        op.drop_index(UNIQUE_NAME, table_name=TABLE)
        with op.batch_alter_table(TABLE) as batch_op:
            batch_op.create_check_constraint(
                "ck_cash_settlement_audits_action", ACTION_CHECK
            )
            batch_op.create_check_constraint(
                "ck_cash_settlement_audits_variance_consistent", VARIANCE_CHECK
            )
    else:
        _rebuild_without_unique(bind)

    _ensure_indexes(bind)
    _backfill_legacy_settlements(bind)


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not inspector.has_table(TABLE):
        return

    indexes = {ix["name"] for ix in inspector.get_indexes(TABLE)}
    for name in (
        "ix_cash_settlement_audits_correction_unique",
        "ix_cash_settlement_audits_shift_created",
    ):
        if name in indexes:
            op.drop_index(name, table_name=TABLE)

    checks = {c["name"] for c in inspector.get_check_constraints(TABLE)}
    columns = {c["name"] for c in inspector.get_columns(TABLE)}
    with op.batch_alter_table(TABLE) as batch_op:
        for name in (
            "ck_cash_settlement_audits_action",
            "ck_cash_settlement_audits_variance_consistent",
        ):
            if name in checks:
                batch_op.drop_constraint(name, type_="check")
        if "variance_reason" in columns:
            batch_op.drop_column("variance_reason")
        batch_op.create_unique_constraint(
            UNIQUE_NAME, ["shift_id", "action"]
        )

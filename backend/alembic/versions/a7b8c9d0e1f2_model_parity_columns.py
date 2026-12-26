"""Model-parity columns the migration history never created.

Revision ID: a7b8c9d0e1f2
Revises: f4a5b6c7d8e9

A fresh PostgreSQL replay (and any create_all-free install) was missing
columns the models declare and long-lived SQLite databases only ever got
from the runtime-schema repair:

* business_settings.tax_rate (Numeric NOT NULL, mirror of financial_rules)
* invoices.shift_id (FK pos_shifts), invoices.tax_rate, invoices.tax_amount
* invoice_items.employee_id (FK employees)

Discovered by copying the live salon database into PostgreSQL: the copy
script inserts by model columns and died on the missing tax_rate. Guarded
by inspection — databases that already carry the columns (every SQLite
install via runtime repair) skip them.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "a7b8c9d0e1f2"
down_revision = "f4a5b6c7d8e9"
branch_labels = None
depends_on = None

_COLUMNS = {
    "business_settings": [
        sa.Column("tax_rate", sa.Numeric(5, 2), nullable=False, server_default="0"),
    ],
    "invoices": [
        sa.Column("shift_id", sa.Integer(), nullable=True),
        sa.Column("tax_rate", sa.Numeric(5, 2), nullable=False, server_default="0"),
        sa.Column("tax_amount", sa.Numeric(10, 2), nullable=False, server_default="0"),
    ],
    "invoice_items": [
        sa.Column("employee_id", sa.Integer(), nullable=True),
    ],
}

_FKS = {
    ("invoices", "shift_id"): ("fk_invoices_shift_id", "pos_shifts", ["shift_id"], ["id"]),
    ("invoice_items", "employee_id"): (
        "fk_invoice_items_employee_id",
        "employees",
        ["employee_id"],
        ["id"],
    ),
}


def _columns(bind, table: str) -> set[str]:
    return {c["name"] for c in inspect(bind).get_columns(table)}


def _fk_names(bind, table: str) -> set[str]:
    return {fk["name"] for fk in inspect(bind).get_foreign_keys(table) if fk["name"]}


def upgrade() -> None:
    bind = op.get_bind()
    tables = set(inspect(bind).get_table_names())
    for table, columns in _COLUMNS.items():
        if table not in tables:
            continue
        existing = _columns(bind, table)
        missing = [c for c in columns if c.name not in existing]
        fk_defs = [
            _FKS[(table, c.name)]
            for c in missing
            if (table, c.name) in _FKS and _FKS[(table, c.name)][0] not in _fk_names(bind, table)
        ]
        if not missing and not fk_defs:
            continue
        with op.batch_alter_table(table) as batch_op:
            for column in missing:
                batch_op.add_column(column.copy())
            for constraint_name, ref_table, local_cols, ref_cols in fk_defs:
                batch_op.create_foreign_key(
                    constraint_name, ref_table, local_cols, ref_cols
                )


def downgrade() -> None:
    bind = op.get_bind()
    tables = set(inspect(bind).get_table_names())
    for table, columns in _COLUMNS.items():
        if table not in tables:
            continue
        existing = _columns(bind, table)
        present = [c for c in columns if c.name in existing]
        if not present:
            continue
        fk_names = _fk_names(bind, table)
        with op.batch_alter_table(table) as batch_op:
            for column in present:
                key = (table, column.name)
                if key in _FKS and _FKS[key][0] in fk_names:
                    batch_op.drop_constraint(_FKS[key][0], type_="foreignkey")
            for column in reversed(present):
                batch_op.drop_column(column.name)

"""Frontdesk wave-2 leftovers: invoice money checks + loyalty ledger index.

Revision ID: c8d9e0f1a2b3
Revises: f4a5b6c7d8e9

Two additive fixes from the six-pages audit (§6.5/§6.7):

1. Money columns on invoices/invoice_items were unguarded. Discount, tax,
   points and totals are stored as *positive* amounts and subtracted by the
   endpoints, so a negative value can only be a bug. These CHECK constraints
   make the database the backstop (the models declare the same constraints
   for `create_all` parity).

   NOTE before deploying: if a production database somehow contains a
   negative legacy row, this migration will fail loudly instead of silently
   rewriting money. Find offenders first, e.g.:
       SELECT id, invoice_no FROM invoices WHERE subtotal_amount < 0
           OR discount_amount < 0 OR total_amount < 0;

2. The loyalty ledger customer lookup orders by (customer_id, created_at)
   and tie-breaks on id; extend ix_loyalty_customer_created to the triple
   the queries actually sort by.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "c8d9e0f1a2b3"
down_revision = "f4a5b6c7d8e9"
branch_labels = None
depends_on = None

INVOICE_CHECK = "ck_invoices_amounts_nonnegative"
INVOICE_CHECK_SQL = (
    "subtotal_amount >= 0 AND discount_amount >= 0 "
    "AND total_amount >= 0 AND tax_amount >= 0 "
    "AND points_redeemed >= 0 AND redemption_discount_amount >= 0 "
    "AND service_charge_amount >= 0"
)
ITEM_QTY_CHECK = "ck_invoice_items_quantity_positive"
ITEM_QTY_SQL = "quantity > 0"
ITEM_AMOUNTS_CHECK = "ck_invoice_items_amounts_nonnegative"
ITEM_AMOUNTS_SQL = (
    "unit_price >= 0 AND total_price >= 0 "
    "AND coalesce(commission_amount, 0) >= 0"
)
LOYALTY_INDEX = "ix_loyalty_customer_created"


def _tables(bind) -> set[str]:
    return set(inspect(bind).get_table_names())


def _check_names(bind, table_name: str) -> set[str]:
    return {c["name"] for c in inspect(bind).get_check_constraints(table_name)}


def _index_names(bind, table_name: str) -> set[str]:
    return {i["name"] for i in inspect(bind).get_indexes(table_name)}


def upgrade() -> None:
    bind = op.get_bind()
    tables = _tables(bind)

    if "invoices" in tables:
        # tax_amount is added by the sibling parity migration a7b8c9d0e1f2 on
        # the other branch of the merge; branch application order is not
        # guaranteed, so ensure the column here (guarded) instead of
        # depending on merge order in a fresh replay.
        invoice_columns = {c["name"] for c in inspect(bind).get_columns("invoices")}
        if "tax_amount" not in invoice_columns:
            op.add_column(
                "invoices",
                sa.Column(
                    "tax_amount",
                    sa.Numeric(10, 2),
                    nullable=False,
                    server_default="0",
                ),
            )
        existing = _check_names(bind, "invoices")
        if INVOICE_CHECK not in existing:
            with op.batch_alter_table("invoices") as batch_op:
                batch_op.create_check_constraint(INVOICE_CHECK, INVOICE_CHECK_SQL)

    if "invoice_items" in tables:
        existing = _check_names(bind, "invoice_items")
        with op.batch_alter_table("invoice_items") as batch_op:
            if ITEM_QTY_CHECK not in existing:
                batch_op.create_check_constraint(ITEM_QTY_CHECK, ITEM_QTY_SQL)
            if ITEM_AMOUNTS_CHECK not in existing:
                batch_op.create_check_constraint(ITEM_AMOUNTS_CHECK, ITEM_AMOUNTS_SQL)

    if "loyalty_ledger_entries" in tables:
        if LOYALTY_INDEX in _index_names(bind, "loyalty_ledger_entries"):
            op.drop_index(LOYALTY_INDEX, table_name="loyalty_ledger_entries")
        op.create_index(
            LOYALTY_INDEX,
            "loyalty_ledger_entries",
            ["customer_id", "created_at", "id"],
        )


def downgrade() -> None:
    bind = op.get_bind()
    tables = _tables(bind)

    if "loyalty_ledger_entries" in tables:
        if LOYALTY_INDEX in _index_names(bind, "loyalty_ledger_entries"):
            op.drop_index(LOYALTY_INDEX, table_name="loyalty_ledger_entries")
            op.create_index(
                LOYALTY_INDEX,
                "loyalty_ledger_entries",
                ["customer_id", "created_at"],
            )

    if "invoice_items" in tables:
        existing = _check_names(bind, "invoice_items")
        with op.batch_alter_table("invoice_items") as batch_op:
            if ITEM_AMOUNTS_CHECK in existing:
                batch_op.drop_constraint(ITEM_AMOUNTS_CHECK, type_="check")
            if ITEM_QTY_CHECK in existing:
                batch_op.drop_constraint(ITEM_QTY_CHECK, type_="check")

    if "invoices" in tables:
        existing = _check_names(bind, "invoices")
        if INVOICE_CHECK in existing:
            with op.batch_alter_table("invoices") as batch_op:
                batch_op.drop_constraint(INVOICE_CHECK, type_="check")

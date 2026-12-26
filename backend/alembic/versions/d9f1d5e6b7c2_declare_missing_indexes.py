"""Declare migration-only indexes in the models; create any still missing.

Revision ID: d9f1d5e6b7c2
Revises: c9f1d5e6b7c2

c4d7e9f1a3b5 (and a8e1c4f29b3d / 1900e37818c4 before it) created a set of
indexes that no model declares, so a fresh `create_all` database silently
lacked them while a migrated one had them. The models now declare every
index below (see each model's `__table_args__`); this migration is the
add-only counterpart -- it creates whichever of them a given database is
still missing, guarded by inspector checks, and never drops or alters an
existing index.

Most entries already exist on any migrated database (that is how they got
there) and are skipped. The genuinely new ones are the loyalty-ledger
time-ordered pair, the invoice-payment shift/invoice+received_at pair,
the employee time-off lookup, and walk_in_queue (status, arrived_at) for
the arrival-ordered board listing.

The two employee uniques are retried here because a3c8e2f5d9b1 deliberately
skips creation when legacy duplicates violate them. If the data still
violates them, creation fails here too and is skipped with a warning --
same contract as a3c8e2f5d9b1: the index waits until the rows are merged
or corrected, the migration itself does not fail.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "d9f1d5e6b7c2"
down_revision = "c9f1d5e6b7c2"
branch_labels = None
depends_on = None

# (index_name, table, columns, unique)
INDEXES = (
    ("ix_customers_phone_is_deleted", "customers", ("phone", "is_deleted"), False),
    ("ix_customers_deleted_archived", "customers", ("is_deleted", "customer_id"), False),
    ("ix_customers_deleted_at", "customers", ("is_deleted", "deleted_at"), False),
    ("ix_appointments_date_status_barber", "appointments", ("appointment_date", "status", "barber_id"), False),
    ("ix_appointments_customer_date", "appointments", ("customer_id", "appointment_date"), False),
    ("ix_invoice_items_service_id", "invoice_items", ("service_id",), False),
    ("ix_invoice_items_product_id", "invoice_items", ("product_id",), False),
    ("ix_service_sessions_appointment", "service_sessions", ("appointment_id",), False),
    ("ix_service_sessions_customer", "service_sessions", ("customer_id",), False),
    ("ix_service_sessions_status", "service_sessions", ("status",), False),
    ("ix_service_sessions_barber_id_status", "service_sessions", ("barber_id", "status"), False),
    ("ix_waitlist_status_priority", "waitlist_entries", ("status", "priority"), False),
    ("ix_waitlist_preferred_date", "waitlist_entries", ("preferred_date",), False),
    ("ix_walk_in_status", "walk_in_queue", ("status",), False),
    ("ix_walk_in_status_arrived", "walk_in_queue", ("status", "arrived_at"), False),
    ("ix_employees_status", "employees", ("status",), False),
    ("ix_employees_user_id", "employees", ("user_id",), False),
    ("ix_employees_phone_primary_unique", "employees", ("phone_primary",), True),
    ("ix_employees_national_id_unique", "employees", ("national_id",), True),
    ("ix_loyalty_customer_created", "loyalty_ledger_entries", ("customer_id", "created_at"), False),
    ("ix_loyalty_entry_type_created", "loyalty_ledger_entries", ("entry_type", "created_at"), False),
    ("ix_invoice_payments_shift_received", "invoice_payments", ("shift_id", "received_at"), False),
    ("ix_invoice_payments_invoice_received", "invoice_payments", ("invoice_id", "received_at"), False),
    ("ix_employee_time_off_date_employee", "employee_time_off", ("off_date", "employee_id"), False),
)


def _index_names(bind, table_name: str) -> set[str]:
    return {idx["name"] for idx in inspect(bind).get_indexes(table_name)}


def _column_names(bind, table_name: str) -> set[str]:
    return {c["name"] for c in inspect(bind).get_columns(table_name)}


def upgrade() -> None:
    bind = op.get_bind()
    table_names = set(inspect(bind).get_table_names())
    created = 0
    for index_name, table_name, columns, unique in INDEXES:
        if table_name not in table_names:
            continue
        if not set(columns) <= _column_names(bind, table_name):
            continue
        if index_name in _index_names(bind, table_name):
            continue
        try:
            op.create_index(index_name, table_name, list(columns), unique=unique)
        except Exception as exc:  # employee uniques vs legacy duplicates
            if unique:
                print(
                    f"  ! skipped {index_name} on {table_name}: {exc} "
                    "(data still violates the unique -- index waits, "
                    "as in a3c8e2f5d9b1)"
                )
                continue
            raise
        created += 1
        print(f"  + {index_name} on {table_name}({', '.join(columns)})")
    print(f"created {created} index(es)")


def downgrade() -> None:
    bind = op.get_bind()
    table_names = set(inspect(bind).get_table_names())
    for index_name, table_name, _columns, _unique in reversed(INDEXES):
        if table_name not in table_names:
            continue
        if index_name in _index_names(bind, table_name):
            op.drop_index(index_name, table_name=table_name)

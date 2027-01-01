"""One active customer per normalized phone number.

Revision ID: c9f1d5e6b7c2
Revises: b9f1d5e6b7c2

`customers.phone` is free text: `0100 123-4567`, `+201001234567` and
`01001234567` were three different customers to every lookup, and nothing
stopped two active rows sharing a number. This migration:

  1. adds nullable `customers.phone_norm`;
  2. backfills it -- digits only, leading +20 / 0020 folded to a single 0
     (a bare leading 20 is folded only at the 12-digit international-mobile
     length, so a national number that merely starts with the digits 20 is
     never rewritten);
  3. dedupes active rows sharing a non-empty phone_norm: the lowest
     customer_id stays active, the rest are soft-archived
     (is_deleted, deleted_at = now UTC,
     archive_reason = 'duplicate: phone_norm unique migration').
     The walk-in placeholder '0000000000' is exempt -- the invoice
     endpoints mint placeholder customers with that number for till sales,
     and they must be able to coexist;
  4. creates the partial unique index `uq_customers_phone_norm_active`
     over phone_norm WHERE NOT is_deleted AND phone_norm IS NOT NULL
     AND phone_norm <> '' AND phone_norm <> '0000000000'.

Endpoint code still check-then-inserts on `phone_norm`; this index is the
database backstop for the race between the check and the insert (and for
every writer that forgets the check). It does not populate phone_norm for
new rows -- that is endpoint work landing alongside it.

Downgrade drops the index and the column. The dedupe archiving is not
reversed: merged duplicates stay archived, with the reason on the row.
"""

import re
from datetime import datetime, timezone

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "c9f1d5e6b7c2"
down_revision = "b9f1d5e6b7c2"
branch_labels = None
depends_on = None

INDEX_NAME = "uq_customers_phone_norm_active"
PLACEHOLDER_PHONE_NORM = "0000000000"
ARCHIVE_REASON = "duplicate: phone_norm unique migration"

# Same predicate as the model declaration in app/models/customer.py.
_PREDICATE = (
    "NOT is_deleted AND phone_norm IS NOT NULL "
    "AND phone_norm <> '' AND phone_norm <> '0000000000'"
)


def _normalize_phone(phone) -> str:
    raw = str(phone or "").strip()
    digits = re.sub(r"\D", "", raw)
    if raw.startswith("+20") and digits.startswith("20"):
        return "0" + digits[2:]
    if digits.startswith("0020"):
        return "0" + digits[4:]
    if digits.startswith("20") and len(digits) == 12:
        return "0" + digits[2:]
    return digits


def _index_names(bind, table_name: str) -> set[str]:
    return {idx["name"] for idx in inspect(bind).get_indexes(table_name)}


def upgrade() -> None:
    bind = op.get_bind()
    if "customers" not in inspect(bind).get_table_names():
        return

    columns = {c["name"] for c in inspect(bind).get_columns("customers")}
    if "phone_norm" not in columns:
        op.add_column(
            "customers",
            sa.Column("phone_norm", sa.String(30), nullable=True),
        )

    rows = bind.execute(
        sa.text("SELECT customer_id, phone, phone_norm, is_deleted FROM customers")
    ).fetchall()

    updates = []
    for customer_id, phone, phone_norm, _is_deleted in rows:
        normalized = _normalize_phone(phone)
        if normalized != (phone_norm or ""):
            updates.append({"customer_id": customer_id, "phone_norm": normalized})
    if updates:
        bind.execute(
            sa.text(
                "UPDATE customers SET phone_norm = :phone_norm "
                "WHERE customer_id = :customer_id"
            ),
            updates,
        )
        print(f"  phone_norm backfilled on {len(updates)} customer(s)")

    # Dedupe among ACTIVE rows only; already-archived rows keep their
    # historical number and never participate.
    active_by_norm: dict[str, list[int]] = {}
    for customer_id, _phone, phone_norm, is_deleted in rows:
        if is_deleted:
            continue
        normalized = _normalize_phone(_phone)
        if not normalized or normalized == PLACEHOLDER_PHONE_NORM:
            continue
        active_by_norm.setdefault(normalized, []).append(customer_id)

    now = datetime.now(timezone.utc)
    archived = 0
    for normalized, customer_ids in sorted(active_by_norm.items()):
        if len(customer_ids) < 2:
            continue
        for duplicate_id in sorted(customer_ids)[1:]:
            bind.execute(
                sa.text(
                    "UPDATE customers SET is_deleted = :is_deleted, "
                    "deleted_at = :deleted_at, archive_reason = :reason "
                    "WHERE customer_id = :customer_id"
                ),
                {
                    "is_deleted": True,
                    "deleted_at": now,
                    "reason": ARCHIVE_REASON,
                    "customer_id": duplicate_id,
                },
            )
            archived += 1
    if archived:
        print(f"  archived {archived} duplicate customer(s) by phone_norm")

    if INDEX_NAME not in _index_names(bind, "customers"):
        op.create_index(
            INDEX_NAME,
            "customers",
            ["phone_norm"],
            unique=True,
            sqlite_where=sa.text(_PREDICATE),
            postgresql_where=sa.text(_PREDICATE),
        )


def downgrade() -> None:
    bind = op.get_bind()
    if "customers" not in inspect(bind).get_table_names():
        return
    if INDEX_NAME in _index_names(bind, "customers"):
        op.drop_index(INDEX_NAME, table_name="customers")
    columns = {c["name"] for c in inspect(bind).get_columns("customers")}
    if "phone_norm" in columns:
        with op.batch_alter_table("customers") as batch_op:
            batch_op.drop_column("phone_norm")

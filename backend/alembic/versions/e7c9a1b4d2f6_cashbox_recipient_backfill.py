"""Backfill cashbox recipient/reference from legacy notes prefixes.

Manual cashbox movements used to encode the beneficiary and reference
inside the free-text ``notes`` column ("المستفيد: …" / "المرجع: …") because
no dedicated columns existed. The columns exist now and the writer no
longer injects the prefixes (Phase 3), so copy any legacy values into
them. ``notes`` itself is left untouched — it is history, and stripping
lines out of it would rewrite what the operator actually typed. The
frontend no longer parses the prefixes out for display either: after
this migration the columns are the single source of truth.

Revision ID: e7c9a1b4d2f6
Revises: idempo20261
"""

import re

from alembic import op
import sqlalchemy as sa


revision = "e7c9a1b4d2f6"
down_revision = "idempo20261"
branch_labels = None
depends_on = None

_RECIPIENT_RE = re.compile(r"المستفيد:\s*([^\n]+)")
_REFERENCE_RE = re.compile(r"المرجع:\s*([^\n]+)")


def upgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(
        sa.text(
            "SELECT id, notes, recipient_name, reference_no "
            "FROM cash_transactions WHERE notes IS NOT NULL"
        )
    ).fetchall()
    for row_id, notes, recipient_name, reference_no in rows:
        updates = {}
        if not recipient_name:
            match = _RECIPIENT_RE.search(notes or "")
            if match:
                updates["recipient_name"] = match.group(1).strip()[:255]
        if not reference_no:
            match = _REFERENCE_RE.search(notes or "")
            if match:
                updates["reference_no"] = match.group(1).strip()[:100]
        if updates:
            assignments = ", ".join(f"{column} = :{column}" for column in updates)
            bind.execute(
                sa.text(f"UPDATE cash_transactions SET {assignments} WHERE id = :row_id"),
                {**updates, "row_id": row_id},
            )


def downgrade() -> None:
    # Data backfill only; values copied into the real columns are valid
    # data and are intentionally kept.
    pass

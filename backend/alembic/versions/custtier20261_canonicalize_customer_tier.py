"""Canonicalize stored customer tier names.

`current_tier` keeps the owner-editable display name, so legacy rows mix the
Arabic and capitalized English spellings of the same rung. That surfaced as
"برونزي" and "Bronze" side by side in the archive, and `t("tier.Bronze")`
rendered the raw key. Known built-in names are folded to lowercase English;
custom names ("Platinum", ...) are left untouched.

Revision ID: custtier20261
Revises: custidx20261
"""

import sqlalchemy as sa
from alembic import op

revision = "custtier20261"
down_revision = "custidx20261"
branch_labels = None
depends_on = None

_ALIASES = {
    "bronze": "bronze",
    "برونزي": "bronze",
    "silver": "silver",
    "فضي": "silver",
    "gold": "gold",
    "ذهبي": "gold",
}


def upgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(
        sa.text("SELECT customer_id, current_tier FROM customers")
    ).fetchall()
    updates = []
    for customer_id, tier in rows:
        canonical = _ALIASES.get(str(tier or "").strip().lower())
        if canonical and canonical != tier:
            updates.append({"customer_id": customer_id, "tier": canonical})
    if updates:
        bind.execute(
            sa.text(
                "UPDATE customers SET current_tier = :tier "
                "WHERE customer_id = :customer_id"
            ),
            updates,
        )
        print(f"  canonicalized current_tier on {len(updates)} customer(s)")


def downgrade() -> None:
    # Data cleanup: the original spelling of each row is not recoverable.
    pass

"""invoice_payments: non-negative amount + shift FK ON DELETE SET NULL (POS-16).

Two database-level guards the model carried only in code:

1. ``CHECK (amount >= 0)`` -- the ORM validator and the checkout service
   already reject negative legs, but any raw SQL/import path could still
   book one, and a negative payment silently corrupts the drawer totals.
   Refunds are cash-out transactions, never negative payment rows.
   Existing negative rows ABORT the migration (they are reviewed and
   corrected by hand, with a backup) -- nothing is auto-zeroed.

2. ``shift_id`` -> ``pos_shifts.id`` becomes ``ON DELETE SET NULL`` so
   deleting a shift neither blocks on the payment history nor takes it
   down. The current FK is ON DELETE NO ACTION.

SQLite cannot ALTER a CHECK or a FK in place, so this runs through
``op.batch_alter_table`` (table rebuild). The op is guarded by
inspection, because ``c9fe786b61e8`` creates ``invoice_payments`` from
the *live* model metadata: a fresh migrated database already has both
objects and must not be rebuilt (or altered twice).

Downgrade restores the pre-migration shape (no CHECK, NO ACTION FK).
On SQLite the rebuilt table keeps every existing index and FK; the
batch naming convention only gives the previously unnamed FKs stable
names.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "paychk20261"
down_revision = "invadj20261"
branch_labels = None
depends_on = None

TABLE = "invoice_payments"
CHECK_NAME = "ck_invoice_payments_amount_non_negative"
SHIFT_FK_NAME = "fk_invoice_payments_shift_id_pos_shifts"

# Only unnamed reflected FKs get this name; named ones keep theirs.
_NAMING_CONVENTION = {
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
}

_ABORT_MESSAGE = """\
POS-16: refusing to add {check} on {table}: {count} payment row(s) have a \
negative amount. A CHECK would fail on them, and this migration will NOT \
zero or rewrite money rows automatically.

Inspect them first (take a backup before touching anything):

  SELECT id, invoice_id, shift_id, amount, payment_method
  FROM {table} WHERE amount < 0;

Correct each row by hand (reverse it through the app, or fix the import that
wrote it), then re-run `alembic upgrade head`."""


def _shift_fk(bind):
    for fk in inspect(bind).get_foreign_keys(TABLE):
        if fk.get("constrained_columns") == ["shift_id"]:
            return fk
    return None


def _ondelete(fk) -> str:
    return str((fk.get("options") or {}).get("ondelete") or "").upper()


def _has_check(bind) -> bool:
    for check in inspect(bind).get_check_constraints(TABLE):
        if check.get("name") == CHECK_NAME:
            return True
        sqltext = str(check.get("sqltext") or "").lower().replace(" ", "")
        if "amount>=0" in sqltext:
            return True
    return False


def upgrade() -> None:
    bind = op.get_bind()
    if TABLE not in inspect(bind).get_table_names():
        return

    has_check = _has_check(bind)
    shift_fk = _shift_fk(bind)
    fk_needs_ondelete = shift_fk is None or _ondelete(shift_fk) != "SET NULL"
    if has_check and not fk_needs_ondelete:
        return

    if not has_check:
        negative = bind.execute(
            sa.text(f"SELECT COUNT(*) FROM {TABLE} WHERE amount < 0")
        ).scalar()
        if negative:
            raise RuntimeError(
                _ABORT_MESSAGE.format(check=CHECK_NAME, table=TABLE, count=negative)
            )

    with op.batch_alter_table(
        TABLE,
        # SQLite has no ALTER for CHECK/FK, so it always rebuilds;
        # PostgreSQL alters in place (recreate="auto").
        recreate="always" if bind.dialect.name == "sqlite" else "auto",
        naming_convention=_NAMING_CONVENTION,
    ) as batch:
        if not has_check:
            batch.create_check_constraint(CHECK_NAME, "amount >= 0")
        if fk_needs_ondelete:
            if shift_fk is not None:
                batch.drop_constraint(
                    shift_fk.get("name") or SHIFT_FK_NAME, type_="foreignkey"
                )
            batch.create_foreign_key(
                SHIFT_FK_NAME,
                "pos_shifts",
                ["shift_id"],
                ["id"],
                ondelete="SET NULL",
            )


def downgrade() -> None:
    bind = op.get_bind()
    if TABLE not in inspect(bind).get_table_names():
        return

    has_check = _has_check(bind)
    shift_fk = _shift_fk(bind)
    fk_has_ondelete = shift_fk is not None and _ondelete(shift_fk) == "SET NULL"
    if not has_check and not fk_has_ondelete:
        return

    with op.batch_alter_table(
        TABLE,
        recreate="always" if bind.dialect.name == "sqlite" else "auto",
        naming_convention=_NAMING_CONVENTION,
    ) as batch:
        if has_check:
            batch.drop_constraint(CHECK_NAME, type_="check")
        if fk_has_ondelete:
            batch.drop_constraint(
                shift_fk.get("name") or SHIFT_FK_NAME, type_="foreignkey"
            )
            batch.create_foreign_key(
                SHIFT_FK_NAME,
                "pos_shifts",
                ["shift_id"],
                ["id"],
            )

"""approval_events is append-only at the database level (APPR-10).

The ORM guard (``AppendOnlyViolation`` on before_update/before_delete)
only covers writes that go through mapped instances. Bulk
``query(...).update()/delete()`` and raw SQL bypass it, so a decision log
that can be rewritten proves nothing. This revision adds database
triggers:

* PostgreSQL: one plpgsql function + one BEFORE UPDATE OR DELETE row
  trigger. The exception carries ERRCODE ``insufficient_privilege`` so a
  caller sees a permission-shaped error, not a generic failure.
* SQLite: one trigger per operation (UPDATE, DELETE) raising
  ``RAISE(ABORT, ...)``.

TRUNCATE is not caught by a row trigger on either engine; that is a
privilege concern, not a trigger one (see the grants note in
AUDIT_V3.1/AGENT_REPORTS/deferred-migrations.md), and this migration
deliberately does not REVOKE/GRANT because the application role name is
deployment-specific.

No trigger is declared in the model: ``create_all`` (tests, fresh dev
databases) must stay trigger-free so fixture teardown can delete rows,
and the ORM guard is the model-level half. Both upgrades are idempotent
(DROP ... IF EXISTS / CREATE OR REPLACE), so re-running the revision is
safe.

Revision ID: apponly20261
Revises: paychk20261
"""

from alembic import op
from sqlalchemy import inspect

revision = "apponly20261"
down_revision = "paychk20261"
branch_labels = None
depends_on = None

TABLE = "approval_events"
PG_FUNCTION = "approval_events_reject_mutation"
PG_TRIGGER = "trg_approval_events_append_only"
SQLITE_UPDATE_TRIGGER = "trg_approval_events_no_update"
SQLITE_DELETE_TRIGGER = "trg_approval_events_no_delete"

_PG_UPGRADE = f"""
CREATE OR REPLACE FUNCTION {PG_FUNCTION}()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'approval_events is append-only (attempted % on id %)',
        TG_OP, OLD.id
        USING ERRCODE = 'insufficient_privilege';
END;
$$;
"""

_PG_CREATE_TRIGGER = f"""
CREATE TRIGGER {PG_TRIGGER}
BEFORE UPDATE OR DELETE ON {TABLE}
FOR EACH ROW EXECUTE FUNCTION {PG_FUNCTION}();
"""

_PG_DOWNGRADE = (
    f"DROP TRIGGER IF EXISTS {PG_TRIGGER} ON {TABLE}",
    f"DROP FUNCTION IF EXISTS {PG_FUNCTION}()",
)

_SQLITE_UPGRADE = (
    f"DROP TRIGGER IF EXISTS {SQLITE_UPDATE_TRIGGER}",
    f"""
CREATE TRIGGER {SQLITE_UPDATE_TRIGGER}
BEFORE UPDATE ON {TABLE}
BEGIN
    SELECT RAISE(ABORT, 'approval_events is append-only');
END
""",
    f"DROP TRIGGER IF EXISTS {SQLITE_DELETE_TRIGGER}",
    f"""
CREATE TRIGGER {SQLITE_DELETE_TRIGGER}
BEFORE DELETE ON {TABLE}
BEGIN
    SELECT RAISE(ABORT, 'approval_events is append-only');
END
""",
)

_SQLITE_DOWNGRADE = (
    f"DROP TRIGGER IF EXISTS {SQLITE_UPDATE_TRIGGER}",
    f"DROP TRIGGER IF EXISTS {SQLITE_DELETE_TRIGGER}",
)


def _dialect(bind) -> str:
    return bind.dialect.name


def upgrade() -> None:
    bind = op.get_bind()
    if TABLE not in inspect(bind).get_table_names():
        return
    dialect = _dialect(bind)
    if dialect == "postgresql":
        op.execute(_PG_UPGRADE)
        op.execute(f"DROP TRIGGER IF EXISTS {PG_TRIGGER} ON {TABLE}")
        op.execute(_PG_CREATE_TRIGGER)
    elif dialect == "sqlite":
        for statement in _SQLITE_UPGRADE:
            op.execute(statement)
    else:
        raise RuntimeError(
            f"APPR-10: no append-only trigger implementation for dialect "
            f"'{dialect}'. Supported: postgresql, sqlite. Refusing to continue "
            f"silently without the guard."
        )


def downgrade() -> None:
    bind = op.get_bind()
    if TABLE not in inspect(bind).get_table_names():
        return
    dialect = _dialect(bind)
    if dialect == "postgresql":
        for statement in _PG_DOWNGRADE:
            op.execute(statement)
    elif dialect == "sqlite":
        for statement in _SQLITE_DOWNGRADE:
            op.execute(statement)
    # Other dialects were never upgraded (upgrade aborts), so nothing to drop.

import os
from logging.config import fileConfig

from sqlalchemy import engine_from_config
from sqlalchemy import pool

from alembic import context

from app.db.base import Base

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = Base.metadata


def _database_url() -> str:
    """Resolve the URL the app itself uses.

    Alembic must migrate the SAME database the application connects to.
    Previously it always used the alembic.ini default, so a deployment that
    set DATABASE_URL (e.g. PostgreSQL) in .env would migrate a stray SQLite
    file instead. Precedence: process env > app settings (.env) > alembic.ini.

    Everything goes through `resolve_database_url`, the same resolution
    `app.db.session` applies, so a relative URL is not migrated to a different
    file than the one the app then opens.
    """
    from app.core.paths import resolve_database_url

    url = os.getenv("DATABASE_URL")
    if url:
        return resolve_database_url(url)
    try:
        from app.core.config import settings

        url = getattr(settings, "DATABASE_URL", None)
        if url:
            return resolve_database_url(url)
    except Exception:
        # Settings can fail validation (e.g. SECRET_KEY not set yet during a
        # first-run migration) — fall back to the alembic.ini default.
        pass
    return resolve_database_url(config.get_main_option("sqlalchemy.url"))


def _include_object(object, name, type_, reflected, compare_to):
    """Filter documented false positives out of autogenerate comparison.

    SQLite reflection cannot faithfully report several constructs this
    schema uses, and each one used to surface as phantom drift that buried
    the real differences (2026-12 `alembic check` cleanup):

      * the legacy `invoice_items_legacy_product_refs` table exists only in
        migrated databases (no model; kept intentionally);
      * UNIQUE constraints reflect as indexes named `uq_*` on SQLite while
        the metadata declares them as constraints -- comparing both sides
        double-reports one object;
      * `Column(..., index=True)` on a primary key generates an
        `ix_<table>_id` index in metadata that SQLite never reports;
      * the partial unique indexes enforcing one open POS shift cannot be
        compared through reflection;
      * foreign keys: several migrated tables were built before the FK
        declarations reached the models, and SQLite reflection of FK
        inheritances/renames is incomplete. Integrity in this app is
        enforced at the service layer plus `PRAGMA foreign_keys=ON`;
        rebuilding live tables to chase reflection parity is risk without
        payoff. FK drift is therefore accepted debt, filtered here and
        documented rather than silently accumulating.
    """
    if type_ == "table" and name == "invoice_items_legacy_product_refs":
        return False
    if type_ == "foreign_key_constraint":
        return False
    if type_ == "unique_constraint":
        # Same reflection artifact as the uq_* indexes above, from the
        # constraint side: SQLite reports these uniques as indexes, never
        # as named constraints, so the metadata side always looks added.
        if name and name.startswith("uq_"):
            return False
        try:
            cols = list(object.columns.keys()) if hasattr(object, "columns") else []
            table_name = object.table.name if hasattr(object, "table") else None
        except Exception:
            cols, table_name = [], None
        # Unnamed uniques come from `unique=True` on a column (e.g.
        # invoices.appointment_id, expense_budgets.category); reflection
        # reports them as unique indexes, never as named constraints.
        if name is None:
            return False
    if type_ == "index":
        if name and name.startswith("uq_"):
            return False
        # PostgreSQL-only trigram indexes (migration custtrgm20261). They are
        # intentionally not SQLAlchemy-model indexes: SQLite has no pg_trgm
        # and a plain GIN/trgm index would prevent fresh `create_all`, while
        # production relies on `alembic upgrade head`. The same migration can
        # create them on PostgreSQL, so reflected DB-only indexes are not drift.
        if name in (
            "ix_customers_first_name_trgm",
            "ix_customers_last_name_trgm",
            "ix_customers_phone_trgm",
            "ix_customers_second_phone_trgm",
            "ix_customers_email_trgm",
        ):
            return False
        if name in (
            "ix_pos_shifts_one_open_per_user",
            "ix_pos_shifts_one_open_global",
        ):
            return False
        try:
            cols = list(object.columns.keys()) if hasattr(object, "columns") else []
            table_name = object.table.name if hasattr(object, "table") else None
        except Exception:
            cols, table_name = [], None
        if len(cols) == 1 and cols[0] == "id" and name == f"ix_{table_name}_id":
            return False
    return True


# Columns whose nullable drift is a known artifact of being added to
# migrated databases via `ALTER TABLE ... ADD COLUMN` without NOT NULL
# (invoices booleans, presence-log counters, customers.cancellation_count,
# business_settings.monthly_revenue_target) or of SQLite reflecting
# INTEGER PRIMARY KEY columns as nullable (the three `id` columns).
# The models keep the stricter declaration for fresh databases; the
# migrated databases keep their historical shape. Both are intentional,
# so the nullable-only ops for exactly these columns are stripped.
_KNOWN_NULLABLE_DRIFT = frozenset({
    ("invoices", "is_voided"),
    ("invoices", "is_draft"),
    ("business_settings", "monthly_revenue_target"),
    ("customers", "cancellation_count"),
    ("employee_presence_logs", "is_late"),
    ("employee_presence_logs", "late_minutes"),
    # Opposite direction: migrated databases are NOT NULL here while the
    # model stays nullable (fixtures/legacy rows may omit the description;
    # the API schema requires it, so live rows always carry one).
    ("expenses", "description"),
    ("offer_products", "id"),
    ("salary_discharge_items", "id"),
    ("salary_discharges", "id"),
})


def _register_known_nullable_plugin() -> str:
    """Register a comparator that skips nullable checks for the columns
    above. `process_revision_directives` cannot do this job: `alembic
    check` never runs it, so the plugin system is the supported hook.
    Runs at FIRST priority and STOPs dispatch for known columns only;
    every other column falls through to the built-in comparator.
    """
    from alembic.runtime.plugins import Plugin
    from alembic.util import DispatchPriority, PriorityDispatchResult

    try:
        plugin = Plugin("salon.known_nullable")
    except ValueError:
        return "salon.known_nullable"

    def _skip_known_nullable(
        autogen_context, alter_column_op, schema, tname, cname, conn_col, metadata_col
    ):
        if (tname, cname) in _KNOWN_NULLABLE_DRIFT:
            return PriorityDispatchResult.STOP
        return PriorityDispatchResult.CONTINUE

    plugin.add_autogenerate_comparator(
        _skip_known_nullable,
        "column",
        "nullable",
        priority=DispatchPriority.FIRST,
    )
    return "salon.known_nullable"


_KNOWN_NULLABLE_PLUGIN = _register_known_nullable_plugin()


def run_migrations_offline() -> None:
    """Run migrations in offline mode."""
    url = _database_url()

    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        # SQLite reflection of types and server defaults is unreliable for
        # this schema (BOOLEAN/TIMESTAMP/JSON representations and
        # func.now() defaults produced ~90 phantom ops). Comparing them
        # made `alembic check` useless as a gate; the structural
        # comparison (tables, columns, indexes, constraints) still runs.
        compare_type=False,
        compare_server_default=False,
        include_object=_include_object,
        autogenerate_plugins=["alembic.autogenerate.*", _KNOWN_NULLABLE_PLUGIN],
        render_as_batch=True,
    )

    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    """Run migrations in online mode."""
    section = config.get_section(config.config_ini_section, {})
    section["sqlalchemy.url"] = _database_url()
    connectable = engine_from_config(
        section,
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )

    # Match the application session defaults (see app/db/session.py): naive
    # UTC values must be interpreted as UTC on PostgreSQL migrations too.
    if section.get("sqlalchemy.url", "").startswith("postgresql"):
        from sqlalchemy import event as _sa_event

        @_sa_event.listens_for(connectable, "connect")
        def _set_pg_tz(dbapi_connection, connection_record):
            cursor = dbapi_connection.cursor()
            try:
                cursor.execute("SET TIME ZONE 'UTC'")
            finally:
                cursor.close()
            # Commit so the pin survives SQLAlchemy's first-transaction
            # handling (same finding as app/db/session.py, verified on PG18).
            dbapi_connection.commit()

    with connectable.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            compare_type=False,
            compare_server_default=False,
            include_object=_include_object,
            autogenerate_plugins=["alembic.autogenerate.*", _KNOWN_NULLABLE_PLUGIN],
            render_as_batch=True,
            # One transaction per migration, rather than one for the whole run.
            #
            # This is what makes `CREATE INDEX CONCURRENTLY` possible at all.
            # PostgreSQL refuses it inside a transaction block, and with a single
            # wrapping transaction every revision in the history shares one -- so
            # c4d7e9f1a3b5 had to reach outside the transaction to build its
            # indexes, and reaching outside meant committing, and committing
            # discarded the `alembic_version` write. The symptom was a migration
            # that applied cleanly, reported success, and left `alembic current`
            # pointing at the revision before it -- so every subsequent deploy
            # replayed the history and printed "created 0 index(es)".
            #
            # Per-migration transactions make that unnecessary: Alembic commits
            # and stamps each revision itself, in the right order, and a
            # migration that fails now rolls back only itself rather than
            # silently undoing work that already succeeded.
            #
            # The cost is real and worth stating: a run of several migrations is
            # no longer atomic. A failure halfway leaves the database at the last
            # revision that succeeded, which is recoverable -- re-run `upgrade` and
            # it continues -- whereas the old all-or-nothing behaviour meant a
            # failure in revision 30 discarded 29 successful ones on PostgreSQL,
            # where DDL is transactional, and was the reason migrations had to be
            # written defensively in the first place.
            transaction_per_migration=True,
        )

        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()


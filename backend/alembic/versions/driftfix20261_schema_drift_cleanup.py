"""Close the schema drift `alembic check` reports against the models.

Everything here is a shape the models declare and the migrated schema never
grew, rather than a product decision. Every step is guarded, so the revision
is a no-op on a database that already matches — which is what keeps the chain
replayable for tests that build a fresh database from zero.

1. Three indexes the models declare (`index=True` on the FK columns of
   `employment_history`) that `hrhist20261` never created: the two
   `employment_contracts` references and `employee_compensations.approved_by_id`.

2. `expense_budgets.category` is declared `unique=True, index=True`, i.e. one
   unique index. `nobranch20261` rebuilt the table from hand-written DDL
   carrying a table-level `UNIQUE (category)` and then added a *non-unique*
   `ix_expense_budgets_category` beside it, so uniqueness lived in a
   constraint the models do not describe. SQLite cannot drop a constraint in
   place, so the (small) table is rebuilt copy-and-move style; PostgreSQL
   swaps the constraint for the index.

3. Column nullability. Columns added to already-migrated tables by
   `ALTER TABLE ... ADD COLUMN` kept the permissive shape, and SQLite reflects
   `INTEGER PRIMARY KEY` as nullable, so the models and these databases
   disagreed on ten columns. `alembic/env.py` used to filter that drift out
   with a `known_nullable` comparator; the columns are aligned here instead,
   and the filter is gone. NULLs are backfilled first, so `SET NOT NULL`
   cannot fail on a database that lost a row through a legacy path.

SQLite has no `ALTER COLUMN`, so a table that needs a nullability change is
rebuilt from its own live DDL (renamed, changed on one column, copied, swapped)
with its indexes and triggers carried over verbatim — no column list is
re-typed, so nothing else can drift in the process.

Revision ID: driftfix20261
Revises: nobranch20261
"""

import re

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "driftfix20261"
down_revision = "nobranch20261"
branch_labels = None
depends_on = None

_MISSING_INDEXES = (
    ("employee_compensations", "ix_employee_compensations_approved_by_id", ["approved_by_id"]),
    ("employment_contracts", "ix_employment_contracts_created_by_id", ["created_by_id"]),
    ("employment_contracts", "ix_employment_contracts_document_id", ["document_id"]),
)

_CATEGORY_INDEX = "ix_expense_budgets_category"

# The model's shape: uniqueness lives on the named index, not in the table.
_BUDGETS_DDL = """
CREATE TABLE expense_budgets_new (
    id INTEGER NOT NULL,
    category VARCHAR(100) NOT NULL,
    monthly_amount NUMERIC(12, 2) NOT NULL,
    created_by_user_id INTEGER,
    updated_by_user_id INTEGER,
    created_at DATETIME DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
    updated_at DATETIME DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT ck_expense_budgets_amount_positive CHECK (monthly_amount > 0),
    FOREIGN KEY(created_by_user_id) REFERENCES users (id),
    FOREIGN KEY(updated_by_user_id) REFERENCES users (id)
)
"""

# The same table with the table-level UNIQUE put back (downgrade).
_BUDGETS_DDL_WITH_CONSTRAINT = """
CREATE TABLE expense_budgets_new (
    id INTEGER NOT NULL,
    category VARCHAR(100) NOT NULL,
    monthly_amount NUMERIC(12, 2) NOT NULL,
    created_by_user_id INTEGER,
    updated_by_user_id INTEGER,
    created_at DATETIME DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
    updated_at DATETIME DEFAULT (CURRENT_TIMESTAMP) NOT NULL,
    PRIMARY KEY (id),
    CONSTRAINT ck_expense_budgets_amount_positive CHECK (monthly_amount > 0),
    FOREIGN KEY(created_by_user_id) REFERENCES users (id),
    FOREIGN KEY(updated_by_user_id) REFERENCES users (id),
    UNIQUE (category)
)
"""

# table -> [(column, nullable, value used to fill existing NULLs)]
# The three `id` columns are the SQLite reflection artifact: `INTEGER PRIMARY
# KEY` is non-nullable in practice (NULL becomes the next rowid) but is
# reported as nullable unless the DDL says NOT NULL. PostgreSQL already
# reports them NOT NULL, so only the SQLite path touches them.
_NULLABLE_ALIGNMENT = {
    "invoices": [("is_voided", False, 0), ("is_draft", False, 0)],
    "business_settings": [("monthly_revenue_target", False, 500000)],
    "customers": [("cancellation_count", False, 0)],
    "employee_presence_logs": [("is_late", False, 0), ("late_minutes", False, 0)],
    # Opposite direction: the model leaves the column nullable while the
    # migrated table is NOT NULL. The API schema requires a description, so
    # relaxing the column cannot lose data.
    "expenses": [("description", True, None)],
    "offer_products": [("id", False, None)],
    "salary_discharges": [("id", False, None)],
    "salary_discharge_items": [("id", False, None)],
}


# --------------------------------------------------------------------------- #
# SQLite DDL surgery
# --------------------------------------------------------------------------- #


def _split_definitions(inner: str) -> list[str]:
    """Split the inside of CREATE TABLE (...) on top-level commas."""
    parts: list[str] = []
    current: list[str] = []
    depth = 0
    quote: str | None = None
    for char in inner:
        if quote:
            current.append(char)
            if char == quote:
                quote = None
            continue
        if char in "'\"":
            quote = char
        elif char == "(":
            depth += 1
        elif char == ")":
            depth -= 1
        elif char == "," and depth == 0:
            parts.append("".join(current))
            current = []
            continue
        current.append(char)
    if current:
        parts.append("".join(current))
    return parts


def _set_nullable(definition: str, nullable: bool) -> str:
    """Add or remove NOT NULL on one column definition."""
    without = re.sub(r"\s+NOT\s+NULL\b", "", definition, flags=re.IGNORECASE)
    if nullable:
        return without
    # Inline PRIMARY KEY must stay last for AUTOINCREMENT to remain valid, and
    # `INTEGER NOT NULL PRIMARY KEY` is still a rowid alias (checked against
    # SQLite 3.50: ids keep auto-assigning).
    primary = re.search(r"\bPRIMARY\s+KEY\b", without, re.IGNORECASE)
    if primary:
        return f"{without[: primary.start()]}NOT NULL {without[primary.start() :]}"
    return f"{without.rstrip()} NOT NULL"


def _retarget(ddl: str, changes: dict[str, bool], new_name: str) -> str:
    """Rewrite a CREATE TABLE statement: new name, new nullability."""
    open_paren = ddl.index("(")
    close_paren = ddl.rindex(")")
    definitions = _split_definitions(ddl[open_paren + 1 : close_paren])

    rewritten = []
    for definition in definitions:
        tokens = definition.strip().split(None, 1)
        column = tokens[0].strip('"[]`') if tokens else ""
        if column in changes:
            definition = _set_nullable(definition, changes[column])
        rewritten.append(definition)

    return f'CREATE TABLE "{new_name}" ({",".join(rewritten)})'


def _sqlite_schema(bind, table: str) -> tuple[str, list[str], list[str]]:
    ddl = bind.execute(
        sa.text("SELECT sql FROM sqlite_master WHERE type='table' AND name=:name"),
        {"name": table},
    ).scalar()
    if not ddl:
        raise RuntimeError(f"sqlite_master has no DDL for table {table!r}")
    indexes = bind.execute(
        sa.text(
            "SELECT sql FROM sqlite_master WHERE type='index' AND tbl_name=:name "
            "AND sql IS NOT NULL"
        ),
        {"name": table},
    ).scalars().all()
    triggers = bind.execute(
        sa.text(
            "SELECT sql FROM sqlite_master WHERE type='trigger' AND tbl_name=:name "
            "AND sql IS NOT NULL"
        ),
        {"name": table},
    ).scalars().all()
    return ddl, list(indexes), list(triggers)


def _rebuild_sqlite(bind, table: str, changes: dict[str, bool]) -> None:
    """Recreate `table` with `changes` applied and everything else untouched."""
    ddl, indexes, triggers = _sqlite_schema(bind, table)
    columns = [column["name"] for column in inspect(bind).get_columns(table)]
    staged = f"{table}__driftfix"

    # SQLite DDL is not transactional here, so a run that failed half-way can
    # leave the staging table behind. Clear it rather than failing on rerun.
    op.execute(f'DROP TABLE IF EXISTS "{staged}"')
    op.execute(_retarget(ddl, changes, staged))
    listed = ", ".join(f'"{column}"' for column in columns)
    op.execute(f'INSERT INTO "{staged}" ({listed}) SELECT {listed} FROM "{table}"')
    op.execute(f'DROP TABLE "{table}"')
    op.execute(f'ALTER TABLE "{staged}" RENAME TO "{table}"')
    # Dropping the table took its indexes and triggers with it; the captured
    # statements name the table (not the staging name), so they reattach as-is.
    for statement in indexes + triggers:
        op.execute(statement)


# --------------------------------------------------------------------------- #
# Steps
# --------------------------------------------------------------------------- #


def _add_missing_indexes(bind) -> None:
    inspector = inspect(bind)
    for table, name, columns in _MISSING_INDEXES:
        if not inspector.has_table(table):
            continue
        if name in {index["name"] for index in inspector.get_indexes(table)}:
            continue
        op.create_index(name, table, columns)


def _has_unique_category_constraint(bind) -> bool:
    """True when a table-level UNIQUE(category) still guards the column.

    SQLite reports it as the implicit `sqlite_autoindex_*` entry, so the
    table's own DDL text is the only portable place to look.
    """
    row = bind.execute(
        sa.text("SELECT sql FROM sqlite_master WHERE type='table' AND name='expense_budgets'")
    ).first()
    if not row or not row[0]:
        return False
    ddl = " ".join(str(row[0]).split()).lower()
    return "unique (category)" in ddl or "unique(category)" in ddl


def _merge_duplicate_categories(bind) -> None:
    """A unique index cannot be built over duplicates.

    `nobranch20261` merged them to the largest row already; anything newer is
    merged the same way, so the migration cannot fail on an older copy.
    """
    budgets = sa.table(
        "expense_budgets",
        sa.column("id"),
        sa.column("category"),
        sa.column("monthly_amount"),
    )
    groups: dict[str, list] = {}
    for row_id, category, amount in bind.execute(
        sa.select(budgets.c.id, budgets.c.category, budgets.c.monthly_amount)
    ).all():
        groups.setdefault(str(category), []).append((row_id, amount))
    for group in groups.values():
        if len(group) < 2:
            continue
        keep_id = max(group, key=lambda row: (float(row[1] or 0), row[0]))[0]
        for row_id, _amount in group:
            if row_id != keep_id:
                bind.execute(budgets.delete().where(budgets.c.id == row_id))


def _rebuild_budgets(bind, ddl: str) -> None:
    op.execute(ddl)
    op.execute(
        "INSERT INTO expense_budgets_new "
        "(id, category, monthly_amount, created_by_user_id, updated_by_user_id, "
        "created_at, updated_at) "
        "SELECT id, category, monthly_amount, created_by_user_id, "
        "updated_by_user_id, created_at, updated_at FROM expense_budgets"
    )
    op.execute("DROP TABLE expense_budgets")
    op.execute("ALTER TABLE expense_budgets_new RENAME TO expense_budgets")


def _category_index(bind) -> dict | None:
    for index in inspect(bind).get_indexes("expense_budgets"):
        if index["name"] == _CATEGORY_INDEX:
            return index
    return None


def _align_category_index(bind, upgrading: bool) -> None:
    """Make `expense_budgets.category` a single unique index (or undo it)."""
    if not inspect(bind).has_table("expense_budgets"):
        return

    if upgrading:
        _merge_duplicate_categories(bind)
        if bind.dialect.name == "sqlite":
            if _has_unique_category_constraint(bind):
                _rebuild_budgets(bind, _BUDGETS_DDL)
        else:
            constraints = {
                constraint["name"]
                for constraint in inspect(bind).get_unique_constraints("expense_budgets")
            }
            if "uq_expense_budgets_category" in constraints:
                op.drop_constraint(
                    "uq_expense_budgets_category", "expense_budgets", type_="unique"
                )
    elif bind.dialect.name == "sqlite":
        _rebuild_budgets(bind, _BUDGETS_DDL_WITH_CONSTRAINT)

    # Re-read the table: a rebuild above took its indexes with it. The
    # requested shape is checked rather than assumed, so replaying the
    # revision against a partially converted table is still safe.
    index = _category_index(bind)
    if index is not None and bool(index.get("unique")) != upgrading:
        op.drop_index(_CATEGORY_INDEX, table_name="expense_budgets")
        index = None
    if index is None:
        op.create_index(
            _CATEGORY_INDEX,
            "expense_budgets",
            ["category"],
            unique=upgrading,
        )
    if not upgrading and bind.dialect.name != "sqlite":
        constraints = {
            constraint["name"]
            for constraint in inspect(bind).get_unique_constraints("expense_budgets")
        }
        if "uq_expense_budgets_category" not in constraints:
            op.create_unique_constraint(
                "uq_expense_budgets_category", "expense_budgets", ["category"]
            )


def _align_nullability(bind) -> None:
    for table, changes in _NULLABLE_ALIGNMENT.items():
        inspector = inspect(bind)
        if not inspector.has_table(table):
            continue
        current = {column["name"]: column for column in inspector.get_columns(table)}
        pending = {
            column: nullable
            for column, nullable, _backfill in changes
            if column in current and bool(current[column]["nullable"]) != nullable
        }
        if not pending:
            continue

        for column, nullable, backfill in changes:
            if column not in pending or backfill is None:
                continue
            bind.execute(
                sa.text(f'UPDATE "{table}" SET "{column}" = :value WHERE "{column}" IS NULL'),
                {"value": backfill},
            )

        if bind.dialect.name == "sqlite":
            _rebuild_sqlite(bind, table, pending)
            continue
        for column, nullable in pending.items():
            verb = "DROP NOT NULL" if nullable else "SET NOT NULL"
            op.execute(f'ALTER TABLE "{table}" ALTER COLUMN "{column}" {verb}')


def upgrade() -> None:
    bind = op.get_bind()
    _add_missing_indexes(bind)
    _align_category_index(bind, upgrading=True)
    _align_nullability(bind)


def downgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)

    # Nullability goes back to the migrated-table shape: the permissive
    # NULL-able columns, NOT NULL on expenses.description, and the SQLite
    # `INTEGER PRIMARY KEY` spelling the earlier chain produced.
    for table, changes in _NULLABLE_ALIGNMENT.items():
        if not inspector.has_table(table):
            continue
        current = {column["name"]: column for column in inspector.get_columns(table)}
        restore = {
            column: not nullable
            for column, nullable, _backfill in changes
            if column in current and bool(current[column]["nullable"]) == nullable
        }
        if not restore:
            continue
        if bind.dialect.name == "sqlite":
            _rebuild_sqlite(bind, table, restore)
        else:
            for column, nullable in restore.items():
                verb = "DROP NOT NULL" if nullable else "SET NOT NULL"
                op.execute(f'ALTER TABLE "{table}" ALTER COLUMN "{column}" {verb}')

    _align_category_index(bind, upgrading=False)

    for table, name, _columns in _MISSING_INDEXES:
        if not inspector.has_table(table):
            continue
        if name in {index["name"] for index in inspector.get_indexes(table)}:
            op.drop_index(name, table_name=table)

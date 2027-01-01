"""PostgreSQL trigram indexes for customer text search.

The customers/archive list endpoints filter `ILIKE '%...%'` on name, phone
and email. Leading wildcards cannot use ordinary B-tree indexes; PostgreSQL's
`pg_trgm` + GIN accelerates substring matching without changing query
semantics. SQLite keeps its correct full-scan fallback for local tests.

Revision ID: custtrgm20261
Revises: apptver20261
"""

from alembic import op

revision = "custtrgm20261"
down_revision = "apptver20261"
branch_labels = None
depends_on = None

_INDEXES = (
    ("ix_customers_first_name_trgm", "first_name"),
    ("ix_customers_last_name_trgm", "last_name"),
    ("ix_customers_phone_trgm", "phone"),
    ("ix_customers_second_phone_trgm", "second_phone"),
    ("ix_customers_email_trgm", "email"),
)


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
        return

    op.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm")
    for index_name, column_name in _INDEXES:
        op.execute(
            f"CREATE INDEX IF NOT EXISTS {index_name} "
            f"ON customers USING gin ({column_name} gin_trgm_ops)"
        )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != "postgresql":
        return
    for index_name, _column_name in _INDEXES:
        op.execute(f"DROP INDEX IF EXISTS {index_name}")
    # Deliberately leave the pg_trgm extension installed: other schemas/objects
    # may use it, and dropping an extension is outside this migration's scope.

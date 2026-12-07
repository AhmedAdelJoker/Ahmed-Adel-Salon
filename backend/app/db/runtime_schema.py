import logging

from sqlalchemy import text

import app.db.base  # noqa: F401
from app.db.base_class import Base
from app.db.session import engine
from app.db.identifiers import assert_valid_identifier

logger = logging.getLogger("app.runtime_schema")


def _alembic_head_matches() -> bool:
    """True when the database is already stamped at the Alembic head.

    A migrated database needs no runtime schema repair: `create_all` and the
    legacy SQLite ALTERs below exist for fresh/unmigrated installs (dev, the
    packaged single-file build) and must not become a second schema source
    that drifts from the migrations on a real deployment.
    """
    try:
        from pathlib import Path

        from alembic.config import Config
        from alembic.script import ScriptDirectory

        ini = Path(__file__).resolve().parents[2] / "alembic.ini"
        config = Config(str(ini)) if ini.exists() else Config()
        head = ScriptDirectory.from_config(config).get_current_head()
        if not head:
            return False
        with engine.connect() as connection:
            row = connection.execute(
                text("SELECT version_num FROM alembic_version")
            ).first()
        return bool(row and row[0] == head)
    except Exception:
        # No alembic_version table (fresh DB), missing ini (packaged build),
        # or any other probe failure: fall back to the legacy repair path.
        return False


def _has_column(connection, table_name: str, column_name: str) -> bool:
    # A PRAGMA's argument is an identifier, so it cannot be a bind parameter.
    # Validated rather than trusted: see app/db/identifiers.py for why.
    assert_valid_identifier(table_name, kind="table name")
    try:
        rows = connection.execute(text(f"PRAGMA table_info({table_name})")).fetchall()
    except Exception:
        return False
    return any(row[1] == column_name for row in rows)


def _ensure_column(connection, table_name: str, column_name: str, ddl: str) -> None:
    if not _has_column(connection, table_name, column_name):
        connection.execute(text(ddl))


def _ensure_index(connection, index_name: str, ddl: str) -> None:
    # `sqlite_master.name` is a *value* in the WHERE clause, not a grammar
    # element, so it binds as a parameter and no identifier is interpolated at
    # all. The only identifier here is the DDL, which is a literal at every call
    # site, so there is nothing to validate and nothing for a scanner to flag.
    try:
        rows = connection.execute(
            text("SELECT name FROM sqlite_master WHERE type='index' AND name = :name"),
            {"name": index_name},
        ).fetchall()
        if not rows:
            connection.execute(text(ddl))
    except Exception:
        pass


def ensure_runtime_schema() -> None:
    if _alembic_head_matches():
        logger.info(
            "Database already at Alembic head — skipping runtime schema repair "
            "(migrations are the single schema source)."
        )
        return

    Base.metadata.create_all(bind=engine)

    # Everything below is SQLite-specific DDL/DML (PRAGMA table_info,
    # sqlite_master, ALTER TABLE ... ADD COLUMN with SQLite types, and raw
    # UPDATE backfills). On other dialects (e.g. Postgres) Alembic
    # migrations are the single source of truth — bail out instead of
    # executing SQLite-dialect statements that would fail there.
    # Behavior on SQLite is unchanged.
    if engine.dialect.name != "sqlite":
        return

    with engine.begin() as connection:
        _ensure_column(
            connection,
            "services",
            "name_ar",
            "ALTER TABLE services ADD COLUMN name_ar VARCHAR(255)",
        )
        _ensure_column(
            connection,
            "services",
            "name_en",
            "ALTER TABLE services ADD COLUMN name_en VARCHAR(255)",
        )
        _ensure_column(
            connection,
            "services",
            "description_ar",
            "ALTER TABLE services ADD COLUMN description_ar TEXT",
        )
        _ensure_column(
            connection,
            "services",
            "description_en",
            "ALTER TABLE services ADD COLUMN description_en TEXT",
        )
        _ensure_column(
            connection,
            "services",
            "image_url",
            "ALTER TABLE services ADD COLUMN image_url VARCHAR(500)",
        )
        _ensure_column(
            connection,
            "services",
            "category",
            "ALTER TABLE services ADD COLUMN category VARCHAR(255)",
        )
        _ensure_column(
            connection,
            "services",
            "category_id",
            "ALTER TABLE services ADD COLUMN category_id INTEGER",
        )

        _ensure_column(
            connection,
            "products",
            "description",
            "ALTER TABLE products ADD COLUMN description TEXT",
        )
        _ensure_column(
            connection,
            "products",
            "category",
            "ALTER TABLE products ADD COLUMN category VARCHAR(255)",
        )
        _ensure_column(
            connection,
            "products",
            "weight",
            "ALTER TABLE products ADD COLUMN weight NUMERIC(10, 2)",
        )

        # Attendance policy columns (late threshold + penalty rate). The UI
        # settings dialog edits both; without these the values it sent were
        # dropped and the engine kept its hardcoded defaults.
        _ensure_column(
            connection,
            "business_settings",
            "late_threshold_minutes",
            "ALTER TABLE business_settings ADD COLUMN late_threshold_minutes INTEGER NOT NULL DEFAULT 15",
        )
        _ensure_column(
            connection,
            "business_settings",
            "late_penalty_per_minute",
            "ALTER TABLE business_settings ADD COLUMN late_penalty_per_minute NUMERIC(10, 2) NOT NULL DEFAULT 0.5",
        )
        _ensure_column(
            connection,
            "business_settings",
            "auto_penalty_enabled",
            "ALTER TABLE business_settings ADD COLUMN auto_penalty_enabled BOOLEAN NOT NULL DEFAULT 1",
        )
        _ensure_column(
            connection,
            "attendance_penalties",
            "source",
            "ALTER TABLE attendance_penalties ADD COLUMN source VARCHAR(20) NOT NULL DEFAULT 'auto'",
        )
        _ensure_column(
            connection,
            "business_settings",
            "penalty_cancel_pin_hash",
            "ALTER TABLE business_settings ADD COLUMN penalty_cancel_pin_hash VARCHAR(255)",
        )

        # `invoices.is_closed` was renamed to `is_voided` (it is the void
        # flag, not "paid"). On an unmigrated database rename the existing
        # column -- with its data -- instead of adding an empty `is_voided`
        # beside an orphaned `is_closed`. Alembic-managed databases take
        # the migration instead (this repair path is skipped at head).
        if _has_column(connection, "invoices", "is_closed") and not _has_column(
            connection, "invoices", "is_voided"
        ):
            connection.execute(
                text("ALTER TABLE invoices RENAME COLUMN is_closed TO is_voided")
            )

        _ensure_column(
            connection,
            "invoices",
            "is_voided",
            "ALTER TABLE invoices ADD COLUMN is_voided BOOLEAN DEFAULT 0",
        )
        _ensure_column(
            connection,
            "invoices",
            "closed_at",
            "ALTER TABLE invoices ADD COLUMN closed_at DATETIME",
        )
        _ensure_column(
            connection,
            "invoices",
            "closed_by_user_id",
            "ALTER TABLE invoices ADD COLUMN closed_by_user_id INTEGER",
        )
        _ensure_column(
            connection,
            "invoices",
            "is_draft",
            "ALTER TABLE invoices ADD COLUMN is_draft BOOLEAN DEFAULT 0",
        )
        _ensure_column(
            connection,
            "invoices",
            "draft_saved_at",
            "ALTER TABLE invoices ADD COLUMN draft_saved_at DATETIME",
        )
        _ensure_column(
            connection,
            "invoices",
            "customer_name_snapshot",
            "ALTER TABLE invoices ADD COLUMN customer_name_snapshot VARCHAR(200)",
        )

        # Add user_id to notifications table
        _ensure_column(
            connection,
            "notifications",
            "user_id",
            "ALTER TABLE notifications ADD COLUMN user_id INTEGER",
        )

        # Granular per-event notification preferences.
        #
        # `preferences` only had a single `notifications_enabled` boolean, so
        # the six switches in the barber's notification settings had nowhere to
        # go: the endpoint could only ever write the master flag. This JSON
        # column holds the individual events.
        _ensure_column(
            connection,
            "preferences",
            "notification_preferences",
            "ALTER TABLE preferences ADD COLUMN notification_preferences TEXT",
        )

        _ensure_column(
            connection,
            "employee_presence_logs",
            "is_late",
            "ALTER TABLE employee_presence_logs ADD COLUMN is_late BOOLEAN DEFAULT 0",
        )
        _ensure_column(
            connection,
            "employee_presence_logs",
            "late_reason",
            "ALTER TABLE employee_presence_logs ADD COLUMN late_reason VARCHAR(500)",
        )
        _ensure_column(
            connection,
            "employee_presence_logs",
            "late_minutes",
            "ALTER TABLE employee_presence_logs ADD COLUMN late_minutes INTEGER DEFAULT 0",
        )
        _ensure_column(
            connection,
            "employee_presence_logs",
            "source",
            "ALTER TABLE employee_presence_logs ADD COLUMN source VARCHAR(30) DEFAULT 'manual'",
        )
        _ensure_column(
            connection,
            "products",
            "image_url",
            "ALTER TABLE products ADD COLUMN image_url VARCHAR(500)",
        )
        _ensure_column(
            connection,
            "expenses",
            "invoice_image_url",
            "ALTER TABLE expenses ADD COLUMN invoice_image_url VARCHAR(500)",
        )
        _ensure_column(
            connection,
            "expenses",
            "recipient_name",
            "ALTER TABLE expenses ADD COLUMN recipient_name VARCHAR(255)",
        )
        _ensure_column(
            connection,
            "expenses",
            "reference_type",
            "ALTER TABLE expenses ADD COLUMN reference_type VARCHAR(50)",
        )
        _ensure_column(
            connection,
            "expenses",
            "reference_id",
            "ALTER TABLE expenses ADD COLUMN reference_id INTEGER",
        )
        _ensure_column(
            connection,
            "expenses",
            "internal_notes",
            "ALTER TABLE expenses ADD COLUMN internal_notes VARCHAR(500)",
        )
        _ensure_column(
            connection,
            "expense_edit_requests",
            "requested_by_role_snapshot",
            "ALTER TABLE expense_edit_requests ADD COLUMN requested_by_role_snapshot VARCHAR(30)",
        )
        _ensure_column(
            connection,
            "expense_edit_requests",
            "manager_reviewed_by_user_id",
            "ALTER TABLE expense_edit_requests ADD COLUMN manager_reviewed_by_user_id INTEGER REFERENCES users(id)",
        )
        _ensure_column(
            connection,
            "expense_edit_requests",
            "manager_reviewed_at",
            "ALTER TABLE expense_edit_requests ADD COLUMN manager_reviewed_at DATETIME",
        )
        _ensure_column(
            connection,
            "expense_edit_requests",
            "manager_decision_note",
            "ALTER TABLE expense_edit_requests ADD COLUMN manager_decision_note TEXT",
        )
        connection.execute(
            text(
                "UPDATE expense_edit_requests SET status = 'pending_manager' "
                "WHERE status = 'pending'"
            )
        )

        _ensure_column(
            connection,
            "business_settings",
            "monthly_revenue_target",
            "ALTER TABLE business_settings ADD COLUMN monthly_revenue_target NUMERIC(12, 2) DEFAULT 500000",
        )
        _ensure_column(
            connection,
            "report_schedules",
            "last_pdf_url",
            "ALTER TABLE report_schedules ADD COLUMN last_pdf_url VARCHAR(500)",
        )
        _ensure_column(
            connection,
            "customers",
            "loyalty_points_earned_at",
            "ALTER TABLE customers ADD COLUMN loyalty_points_earned_at TIMESTAMP",
        )

        # When the barber started the service. The workstation rebuilds its
        # timer from this, so without it a refresh mid-service reset the clock.
        _ensure_column(
            connection,
            "appointments",
            "started_at",
            "ALTER TABLE appointments ADD COLUMN started_at DATETIME",
        )

        # The employee's own email. `users.email` is the *login* address and is
        # NULL for staff without an account, so there was nowhere to record an
        # address for most of the roster.
        _ensure_column(
            connection,
            "employees",
            "email",
            "ALTER TABLE employees ADD COLUMN email VARCHAR(255)",
        )
        # Contract end date for temporary/part-time hires. A DATE, not DATETIME:
        # a contract ends on a day, and there is no time of day to mean anything.
        _ensure_column(
            connection,
            "employees",
            "contract_end_date",
            "ALTER TABLE employees ADD COLUMN contract_end_date DATE",
        )
        # Archive trail: when someone left, why, and who decided. `status` alone
        # could not answer any of the three, so the archive page printed a hire
        # date and no departure date. Nullable with no backfill — a row that was
        # already `resigned` never had an agreed leaving date to carry over.
        _ensure_column(
            connection,
            "employees",
            "archived_at",
            "ALTER TABLE employees ADD COLUMN archived_at DATETIME",
        )
        _ensure_column(
            connection,
            "employees",
            "archive_reason",
            "ALTER TABLE employees ADD COLUMN archive_reason VARCHAR(500)",
        )
        _ensure_column(
            connection,
            "employees",
            "archived_by_user_id",
            "ALTER TABLE employees ADD COLUMN archived_by_user_id INTEGER "
            "REFERENCES users(id)",
        )

        _ensure_index(connection, "ix_invoices_created_at", "CREATE INDEX ix_invoices_created_at ON invoices (created_at)")
        _ensure_index(connection, "ix_invoices_barber_created", "CREATE INDEX ix_invoices_barber_created ON invoices (barber_id, created_at)")
        _ensure_index(connection, "ix_expenses_expense_date", "CREATE INDEX ix_expenses_expense_date ON expenses (expense_date)")
        _ensure_index(connection, "ix_expenses_created_at", "CREATE INDEX ix_expenses_created_at ON expenses (created_at)")
        _ensure_index(connection, "ix_appointments_date_status_barber", "CREATE INDEX ix_appointments_date_status_barber ON appointments (appointment_date, status, barber_id)")
        _ensure_index(connection, "ix_customers_is_deleted", "CREATE INDEX ix_customers_is_deleted ON customers (is_deleted)")
        _ensure_index(connection, "ix_invoice_items_invoice_id", "CREATE INDEX ix_invoice_items_invoice_id ON invoice_items (invoice_id)")
        _ensure_index(connection, "ix_cash_transactions_date", "CREATE INDEX ix_cash_transactions_date ON cash_transactions (transaction_date)")

        # Activity log list filters (mirror of ActivityLog.__table_args__):
        # without these a create_all-built database has no index at all on
        # the fastest-growing table in the system.
        _ensure_index(connection, "ix_activity_logs_created", "CREATE INDEX ix_activity_logs_created ON activity_logs (created_at)")
        _ensure_index(connection, "ix_activity_logs_user_created", "CREATE INDEX ix_activity_logs_user_created ON activity_logs (user_id, created_at)")
        _ensure_index(connection, "ix_activity_logs_created_action", "CREATE INDEX ix_activity_logs_created_action ON activity_logs (created_at, action)")
        _ensure_index(connection, "ix_activity_logs_action_created", "CREATE INDEX ix_activity_logs_action_created ON activity_logs (action, created_at)")
        _ensure_index(connection, "ix_activity_logs_entity_created", "CREATE INDEX ix_activity_logs_entity_created ON activity_logs (entity_type, created_at)")
        _ensure_index(connection, "ix_activity_logs_entity_id_created", "CREATE INDEX ix_activity_logs_entity_id_created ON activity_logs (entity_type, entity_id, created_at)")

        # ── POS attribution + tax (Phase 1) ────────────────────────────────
        #
        # New columns on an existing SQLite database. `create_all` covers a
        # fresh one; these ALTERs bring an old database up to the models.
        _ensure_column(
            connection,
            "invoice_items",
            "employee_id",
            "ALTER TABLE invoice_items ADD COLUMN employee_id INTEGER REFERENCES employees(id)",
        )
        _ensure_column(
            connection,
            "expenses",
            "shift_id",
            "ALTER TABLE expenses ADD COLUMN shift_id INTEGER REFERENCES pos_shifts(id)",
        )
        _ensure_column(
            connection,
            "invoices",
            "shift_id",
            "ALTER TABLE invoices ADD COLUMN shift_id INTEGER REFERENCES pos_shifts(id)",
        )
        _ensure_column(
            connection,
            "pos_shifts",
            "close_reason",
            "ALTER TABLE pos_shifts ADD COLUMN close_reason VARCHAR(40)",
        )
        _ensure_column(
            connection,
            "pos_shifts",
            "denominations_json",
            "ALTER TABLE pos_shifts ADD COLUMN denominations_json TEXT",
        )
        _ensure_column(
            connection,
            "pos_shifts",
            "discrepancy_note",
            "ALTER TABLE pos_shifts ADD COLUMN discrepancy_note TEXT",
        )
        _ensure_column(
            connection,
            "pos_shifts",
            "opened_by_user_id",
            "ALTER TABLE pos_shifts ADD COLUMN opened_by_user_id INTEGER REFERENCES users(id)",
        )
        _ensure_column(
            connection,
            "pos_shifts",
            "closed_by_user_id",
            "ALTER TABLE pos_shifts ADD COLUMN closed_by_user_id INTEGER REFERENCES users(id)",
        )
        _ensure_column(
            connection,
            "pos_shifts",
            "manager_reviewed_by_user_id",
            "ALTER TABLE pos_shifts ADD COLUMN manager_reviewed_by_user_id INTEGER REFERENCES users(id)",
        )
        _ensure_column(
            connection,
            "pos_shifts",
            "manager_review_note",
            "ALTER TABLE pos_shifts ADD COLUMN manager_review_note TEXT",
        )
        _ensure_column(
            connection,
            "cash_transactions",
            "shift_id",
            "ALTER TABLE cash_transactions ADD COLUMN shift_id INTEGER REFERENCES pos_shifts(id)",
        )
        # Phase 0 money-safety: client-generated idempotency keys on the
        # two create paths that move money (manual cash movement +
        # expense). The columns are new, so every existing row is NULL
        # and the unique indexes below cannot collide with history.
        # cashbox_accounts itself arrives via create_all above.
        _ensure_column(
            connection,
            "cash_transactions",
            "idempotency_key",
            "ALTER TABLE cash_transactions ADD COLUMN idempotency_key VARCHAR(100)",
        )
        _ensure_column(
            connection,
            "expenses",
            "idempotency_key",
            "ALTER TABLE expenses ADD COLUMN idempotency_key VARCHAR(100)",
        )
        _ensure_index(
            connection,
            "uq_cash_transactions_creator_idempotency_key",
            "CREATE UNIQUE INDEX uq_cash_transactions_creator_idempotency_key "
            "ON cash_transactions (created_by_user_id, idempotency_key)",
        )
        _ensure_index(
            connection,
            "uq_expenses_creator_idempotency_key",
            "CREATE UNIQUE INDEX uq_expenses_creator_idempotency_key "
            "ON expenses (created_by_user_id, idempotency_key)",
        )
        # Phase 1: recipient_name column (was encoded in notes text) and
        # the composite indexes behind the vault/archive aggregates.
        # CHECK constraints live in the models/migration — SQLite cannot
        # add them to an existing table without a rebuild, and the
        # Alembic path owns that on migrated databases.
        _ensure_column(
            connection,
            "cash_transactions",
            "recipient_name",
            "ALTER TABLE cash_transactions ADD COLUMN recipient_name VARCHAR(255)",
        )
        _ensure_index(
            connection,
            "ix_cash_transactions_vault_range",
            "CREATE INDEX ix_cash_transactions_vault_range "
            "ON cash_transactions (is_voided, direction, payment_method, transaction_date)",
        )
        _ensure_index(
            connection,
            "ix_cash_transactions_range_direction",
            "CREATE INDEX ix_cash_transactions_range_direction "
            "ON cash_transactions (is_voided, transaction_date, direction)",
        )
        _ensure_index(
            connection,
            "ix_expenses_status_business_category",
            "CREATE INDEX ix_expenses_status_business_category "
            "ON expenses (status, business_date, category)",
        )
        _ensure_index(
            connection,
            "ix_expenses_status_business_payment",
            "CREATE INDEX ix_expenses_status_business_payment "
            "ON expenses (status, business_date, payment_method)",
        )
        _ensure_index(
            connection,
            "ix_expenses_status_business_creator",
            "CREATE INDEX ix_expenses_status_business_creator "
            "ON expenses (status, business_date, created_by_user_id)",
        )
        _ensure_index(
            connection,
            "ix_expenses_business_date_id",
            "CREATE INDEX ix_expenses_business_date_id "
            "ON expenses (business_date, id)",
        )
        _ensure_index(
            connection,
            "uq_expenses_cash_transaction_id",
            "CREATE UNIQUE INDEX uq_expenses_cash_transaction_id "
            "ON expenses (cash_transaction_id) WHERE cash_transaction_id IS NOT NULL",
        )
        connection.execute(
            text(
                "UPDATE pos_shifts SET opened_by_user_id = user_id "
                "WHERE opened_by_user_id IS NULL AND user_id IS NOT NULL"
            )
        )
        connection.execute(
            text(
                """
                UPDATE cash_transactions
                SET shift_id = reference_id
                WHERE shift_id IS NULL
                  AND reference_type = 'pos_shift'
                  AND is_voided = FALSE
                  AND EXISTS (
                      SELECT 1 FROM pos_shifts
                      WHERE pos_shifts.id = cash_transactions.reference_id
                  )
                """
            )
        )
        connection.execute(
            text(
                """
                UPDATE cash_transactions
                SET shift_id = (
                    SELECT invoices.shift_id FROM invoices
                    WHERE invoices.id = cash_transactions.reference_id
                )
                WHERE shift_id IS NULL
                  AND reference_type = 'invoice'
                  AND is_voided = FALSE
                """
            )
        )
        connection.execute(
            text(
                """
                UPDATE cash_transactions
                SET shift_id = (
                    SELECT expenses.shift_id FROM expenses
                    WHERE expenses.id = cash_transactions.reference_id
                )
                WHERE shift_id IS NULL
                  AND reference_type = 'expense'
                  AND is_voided = FALSE
                """
            )
        )
        _ensure_column(
            connection,
            "invoices",
            "tax_rate",
            "ALTER TABLE invoices ADD COLUMN tax_rate NUMERIC(5,2) DEFAULT 0 NOT NULL",
        )
        _ensure_column(
            connection,
            "invoices",
            "tax_amount",
            "ALTER TABLE invoices ADD COLUMN tax_amount NUMERIC(10,2) DEFAULT 0 NOT NULL",
        )
        _ensure_column(
            connection,
            "business_settings",
            "tax_rate",
            "ALTER TABLE business_settings ADD COLUMN tax_rate NUMERIC(5,2) DEFAULT 0 NOT NULL",
        )
        _ensure_column(
            connection,
            "appointments",
            "total_estimated_price",
            "ALTER TABLE appointments ADD COLUMN total_estimated_price NUMERIC(10,2) DEFAULT 0 NOT NULL",
        )
        _ensure_column(
            connection,
            "appointments",
            "total_estimated_duration_minutes",
            "ALTER TABLE appointments ADD COLUMN total_estimated_duration_minutes INTEGER DEFAULT 30 NOT NULL",
        )

        _ensure_index(
            connection,
            "ix_pos_shifts_status",
            "CREATE INDEX ix_pos_shifts_status ON pos_shifts (status)",
        )
        _ensure_index(
            connection,
            "ix_pos_shifts_user_id_opened_at",
            "CREATE INDEX ix_pos_shifts_user_id_opened_at ON pos_shifts (user_id, opened_at)",
        )
        _ensure_index(
            connection,
            "ix_invoice_items_employee_id",
            "CREATE INDEX ix_invoice_items_employee_id ON invoice_items (employee_id)",
        )
        _ensure_index(
            connection,
            "ix_expenses_shift_id",
            "CREATE INDEX ix_expenses_shift_id ON expenses (shift_id)",
        )
        _ensure_index(
            connection,
            "ix_invoices_shift_id",
            "CREATE INDEX ix_invoices_shift_id ON invoices (shift_id)",
        )
        _ensure_index(
            connection,
            "ix_cash_transactions_shift_id",
            "CREATE INDEX ix_cash_transactions_shift_id ON cash_transactions (shift_id)",
        )
        _ensure_index(
            connection,
            "ix_invoice_payments_shift_id",
            "CREATE INDEX ix_invoice_payments_shift_id ON invoice_payments (shift_id)",
        )

        # ── Barber earnings queries ────────────────────────────────────────
        #
        # `/barber/earnings-summary` runs three period aggregates, each shaped
        # as `barber_id = ? AND is_draft = 0 AND created_at >= ?`. The existing
        # `ix_invoices_barber_created` is `(barber_id, created_at)`, so the
        # `is_draft` equality has to be applied as a residual filter and the date
        # range can only be evaluated per row — every non-draft invoice for that
        # barber is fetched and then discarded.
        #
        # `(barber_id, is_draft, created_at)` puts the two equalities first so
        # all three period queries become pure range scans. The column order is
        # the whole point; swapping any pair makes it unusable again.
        _ensure_index(
            connection,
            "ix_invoices_barber_draft_created",
            "CREATE INDEX ix_invoices_barber_draft_created "
            "ON invoices (barber_id, is_draft, created_at)",
        )

        # `selectinload(Appointment.services)` issues
        # `SELECT ... WHERE appointment_services.appointment_id IN (...)`.
        # Four barber endpoints rely on it (`/queue`, `/calendar`, `/schedule`,
        # `/appointments/{id}`), and the column had no index, so each of those
        # did a full scan of the join table.
        _ensure_index(
            connection,
            "ix_appointment_services_appointment",
            "CREATE INDEX ix_appointment_services_appointment "
            "ON appointment_services (appointment_id)",
        )

        # `/barber/stats` sums undeducted advances by employee. The existing
        # `(employee_id)` index served that, but left `is_deducted` as a residual
        # filter; both equalities now lead the key.
        _ensure_index(
            connection,
            "ix_salary_advances_employee_deducted",
            "CREATE INDEX ix_salary_advances_employee_deducted "
            "ON salary_advances (employee_id, is_deducted)",
        )

        # ── One person, one identity ───────────────────────────────────────
        #
        # The API answers 409 for a duplicate phone or national id; these
        # indexes are the last line of defence, so no future endpoint can store
        # what the rules forbid. A database that still holds duplicates simply
        # keeps working: the CREATE fails, `_ensure_index` swallows it, boot is
        # never blocked, and the index is retried on the next start once the
        # data is fixed. (`national_id` allows multiple NULLs on SQLite, so the
        # many staff without a recorded id are no conflict.)
        _ensure_index(
            connection,
            "ix_employees_phone_primary_unique",
            "CREATE UNIQUE INDEX ix_employees_phone_primary_unique "
            "ON employees (phone_primary)",
        )
        _ensure_index(
            connection,
            "ix_employees_national_id_unique",
            "CREATE UNIQUE INDEX ix_employees_national_id_unique "
            "ON employees (national_id)",
        )

        # Create new tables for attendance archives and penalties
        from app.models.employee_presence_log import AttendanceArchive, AttendancePenalty
        AttendanceArchive.__table__.create(connection, checkfirst=True)
        AttendancePenalty.__table__.create(connection, checkfirst=True)

        connection.execute(
            text("UPDATE products SET unit = 'g' WHERE unit IS NULL OR unit = '' OR unit = 'pcs'")
        )
        connection.execute(
            text("UPDATE services SET category = 'عام' WHERE category IS NULL OR TRIM(category) = ''")
        )

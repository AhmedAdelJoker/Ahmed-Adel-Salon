"""Employment history: contracts and compensations with effective dating.

Adds `employment_contracts` and `employee_compensations` — the agreed terms
behind the current-value columns on `employees` — and backfills one initial
row per existing employee from those columns. The current-value columns stay
exactly as they are (every existing reader keeps working); from here on the
create/update paths append history rows alongside them (dual-write), so the
tables fill themselves going forward.

Revision ID: hrhist20261
Revises: invint20261
"""

from alembic import op
import sqlalchemy as sa


revision = "hrhist20261"
down_revision = "invint20261"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "employment_contracts",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("employee_id", sa.Integer(), nullable=False),
        sa.Column("contract_type", sa.String(length=30), nullable=False),
        sa.Column("start_date", sa.Date(), nullable=False),
        sa.Column("end_date", sa.Date(), nullable=True),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("document_id", sa.Integer(), nullable=True),
        sa.Column("created_by_id", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["employee_id"], ["employees.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["document_id"], ["employee_documents.id"]),
        sa.ForeignKeyConstraint(["created_by_id"], ["users.id"]),
        sa.CheckConstraint("end_date IS NULL OR end_date >= start_date", name="ck_contracts_dates_order"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_contracts_employee_start", "employment_contracts", ["employee_id", "start_date"])
    op.create_index("ix_contracts_employee_status", "employment_contracts", ["employee_id", "status"])
    op.create_index("ix_employment_contracts_employee_id", "employment_contracts", ["employee_id"])

    op.create_table(
        "employee_compensations",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("employee_id", sa.Integer(), nullable=False),
        sa.Column("effective_from", sa.Date(), nullable=False),
        sa.Column("effective_to", sa.Date(), nullable=True),
        sa.Column("base_salary", sa.Numeric(10, 2), nullable=False),
        sa.Column("commission_rate", sa.Numeric(5, 2), nullable=False),
        sa.Column("fixed_bonus", sa.Numeric(10, 2), nullable=False),
        sa.Column("approved_by_id", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["employee_id"], ["employees.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["approved_by_id"], ["users.id"]),
        sa.CheckConstraint(
            "effective_to IS NULL OR effective_to >= effective_from",
            name="ck_compensations_dates_order",
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_compensations_employee_from", "employee_compensations", ["employee_id", "effective_from"])
    op.create_index("ix_employee_compensations_employee_id", "employee_compensations", ["employee_id"])

    # Backfill: one initial row per employee from the current-value columns.
    # `date()` exists on both SQLite and Postgres; a missing hire date falls
    # back to the migration day rather than dropping the row.
    op.execute(
        """
        INSERT INTO employment_contracts
            (employee_id, contract_type, start_date, end_date, status, created_at)
        SELECT
            id,
            COALESCE(employment_type, 'full_time'),
            COALESCE(date(hire_date), CURRENT_DATE),
            contract_end_date,
            CASE WHEN status = 'resigned' THEN 'ended' ELSE 'active' END,
            CURRENT_TIMESTAMP
        FROM employees
        """
    )
    op.execute(
        """
        INSERT INTO employee_compensations
            (employee_id, effective_from, base_salary, commission_rate, fixed_bonus, created_at)
        SELECT
            id,
            COALESCE(date(hire_date), CURRENT_DATE),
            COALESCE(base_salary, 0),
            COALESCE(commission_rate, 0),
            COALESCE(fixed_bonus, 0),
            CURRENT_TIMESTAMP
        FROM employees
        """
    )


def downgrade() -> None:
    op.drop_index("ix_employee_compensations_employee_id", table_name="employee_compensations")
    op.drop_index("ix_compensations_employee_from", table_name="employee_compensations")
    op.drop_table("employee_compensations")
    op.drop_index("ix_employment_contracts_employee_id", table_name="employment_contracts")
    op.drop_index("ix_contracts_employee_status", table_name="employment_contracts")
    op.drop_index("ix_contracts_employee_start", table_name="employment_contracts")
    op.drop_table("employment_contracts")

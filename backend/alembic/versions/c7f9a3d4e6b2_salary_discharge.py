"""salary discharge (Kash El-Istihaq) — Egyptian monthly sheets

Revision ID: c7f9a3d4e6b2
Revises: b5f2c8e1a9d6
Create Date: 2026-11-19 08:00:00.000000
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "c7f9a3d4e6b2"
down_revision: Union[str, None] = "b5f2c8e1a9d6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    if not inspector.has_table("salary_discharges"):
        op.create_table(
            "salary_discharges",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("month", sa.Integer(), nullable=False),
            sa.Column("year", sa.Integer(), nullable=False),
            sa.Column("status", sa.String(length=20), nullable=False, server_default="draft"),
            sa.Column("created_by_id", sa.Integer(), nullable=True),
            sa.Column("approved_by_id", sa.Integer(), nullable=True),
            sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("notes", sa.String(length=500), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.ForeignKeyConstraint(["created_by_id"], ["users.id"]),
            sa.ForeignKeyConstraint(["approved_by_id"], ["users.id"]),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint("month", "year", name="uq_salary_discharges_month_year"),
        )
        op.create_index("ix_salary_discharges_id", "salary_discharges", ["id"], unique=False)
        op.create_index("ix_salary_discharges_month", "salary_discharges", ["month"], unique=False)
        op.create_index("ix_salary_discharges_year", "salary_discharges", ["year"], unique=False)
        op.create_index("ix_salary_discharges_status", "salary_discharges", ["status"], unique=False)

    if not inspector.has_table("salary_discharge_items"):
        op.create_table(
            "salary_discharge_items",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("discharge_id", sa.Integer(), nullable=False),
            sa.Column("payroll_record_id", sa.Integer(), nullable=True),
            sa.Column("employee_id", sa.Integer(), nullable=False),
            sa.Column("employee_name_snapshot", sa.String(length=255), nullable=False),
            sa.Column("role_snapshot", sa.String(length=100), nullable=True),
            sa.Column("base_salary", sa.Numeric(10, 2), nullable=False, server_default="0.00"),
            sa.Column("commission_amount", sa.Numeric(10, 2), nullable=False, server_default="0.00"),
            sa.Column("bonus_amount", sa.Numeric(10, 2), nullable=False, server_default="0.00"),
            sa.Column("deduction_amount", sa.Numeric(10, 2), nullable=False, server_default="0.00"),
            sa.Column("advance_amount", sa.Numeric(10, 2), nullable=False, server_default="0.00"),
            sa.Column("net_salary", sa.Numeric(10, 2), nullable=False, server_default="0.00"),
            sa.Column("departure_day", sa.Integer(), nullable=True),
            sa.Column("days_worked_in_month", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.ForeignKeyConstraint(["discharge_id"], ["salary_discharges.id"]),
            sa.ForeignKeyConstraint(["payroll_record_id"], ["payroll_records.id"]),
            sa.ForeignKeyConstraint(["employee_id"], ["employees.id"]),
            sa.PrimaryKeyConstraint("id"),
        )
        op.create_index("ix_salary_discharge_items_id", "salary_discharge_items", ["id"], unique=False)
        op.create_index("ix_salary_discharge_items_discharge_id", "salary_discharge_items", ["discharge_id"], unique=False)
        op.create_index("ix_salary_discharge_items_payroll_record_id", "salary_discharge_items", ["payroll_record_id"], unique=False)
        op.create_index("ix_salary_discharge_items_employee_id", "salary_discharge_items", ["employee_id"], unique=False)

    columns = [c["name"] for c in inspector.get_columns("payroll_records")]
    if "discharge_id" not in columns:
        op.add_column("payroll_records", sa.Column("discharge_id", sa.Integer(), nullable=True))
        op.create_index("ix_payroll_records_discharge_id", "payroll_records", ["discharge_id"], unique=False)


def downgrade() -> None:
    if sa.inspect(op.get_bind()).has_table("salary_discharge_items"):
        op.drop_table("salary_discharge_items")
    if sa.inspect(op.get_bind()).has_table("salary_discharges"):
        op.drop_table("salary_discharges")

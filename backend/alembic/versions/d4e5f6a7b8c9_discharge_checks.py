"""salary_discharges month/year/status check constraints

Revision ID: d4e5f6a7b8c9
Revises: p5c6d7e8f9a0
Create Date: 2026-12-06
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "d4e5f6a7b8c9"
down_revision: Union[str, None] = "p5c6d7e8f9a0"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_CHECKS = {
    "ck_salary_discharges_month": "month BETWEEN 1 AND 12",
    "ck_salary_discharges_year": "year BETWEEN 2000 AND 2100",
    "ck_salary_discharges_status": "status IN ('draft', 'approved', 'paid', 'cancelled')",
}


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not inspector.has_table("salary_discharges"):
        return
    existing = {
        c["name"] for c in inspector.get_check_constraints("salary_discharges")
    }
    missing = {k: v for k, v in _CHECKS.items() if k not in existing}
    if not missing:
        return
    with op.batch_alter_table("salary_discharges") as batch_op:
        for name, sqltext in missing.items():
            batch_op.create_check_constraint(name, sqltext)


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if not inspector.has_table("salary_discharges"):
        return
    existing = {
        c["name"] for c in inspector.get_check_constraints("salary_discharges")
    }
    present = {k: v for k, v in _CHECKS.items() if k in existing}
    if not present:
        return
    with op.batch_alter_table("salary_discharges") as batch_op:
        for name in present:
            batch_op.drop_constraint(name, type_="check")

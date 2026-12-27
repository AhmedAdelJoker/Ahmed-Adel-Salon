"""unique_users_email

Revision ID: uniqemail20261
Revises: b361a4aafa0f
Create Date: 2026-12-16

Email is the only identity-ish field on users besides username, and the
profile API already refuses duplicates with a 409. Without a DB constraint
two concurrent updates can still write the same address. The index is
partial so staff without an email (NULL or "") stay allowed.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'uniqemail20261'
down_revision: Union[str, None] = 'b361a4aafa0f'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

INDEX_NAME = 'uq_users_email'


def upgrade() -> None:
    bind = op.get_bind()
    duplicate_groups = bind.execute(
        sa.text(
            "SELECT COUNT(*) FROM ("
            "SELECT email FROM users "
            "WHERE email IS NOT NULL AND email != '' "
            "GROUP BY email HAVING COUNT(*) > 1)"
        )
    ).scalar()
    if duplicate_groups:
        raise RuntimeError(
            f"Cannot create {INDEX_NAME}: {duplicate_groups} duplicate email "
            "group(s) exist in users. Resolve them, then re-run the migration."
        )
    op.create_index(
        INDEX_NAME,
        'users',
        ['email'],
        unique=True,
        sqlite_where=sa.text("email IS NOT NULL AND email != ''"),
        postgresql_where=sa.text("email IS NOT NULL AND email != ''"),
    )


def downgrade() -> None:
    op.drop_index(INDEX_NAME, table_name='users')

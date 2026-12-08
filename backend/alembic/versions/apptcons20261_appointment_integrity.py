"""Appointment integrity constraints: session FK, booking_source, service-line floors.

Revision ID: apptcons20261
Revises: custtier20261

Three gaps the models carried openly:

1. `appointments.session_id` was a plain Integer with no ForeignKey, so a
   booking could reference a session that does not exist (or was deleted).
   It now references `service_sessions.id`; dangling values are nulled
   first (they pointed at nothing, so no information is lost).

2. `appointments.booking_source` had no vocabulary constraint. Every
   writer stores 'shop' (desk-created), 'online' (public booking) or
   'walk_in' (queue conversion — barber endpoints compare on it); anything
   else is a typo that source-based reports silently miss. Unknown stored
   values are normalized to 'shop' before the CHECK is added.

3. `appointment_services` accepted negative quantities/prices/durations.
   The invoice path already rejects quantity <= 0 and price < 0, so these
   rows could only be writer bugs; clamp them (quantity -> 1, price and
   duration -> 0) and constrain the columns to match.

Deliberately NOT in this migration: an optimistic-locking `version`
column. That needs an API contract (clients must send the version they
read; every mutation path must bump it) — schema alone would be inert
debt. It belongs with the endpoint changes that enforce it.
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy import inspect

revision: str = "apptcons20261"
down_revision: Union[str, None] = "custtier20261"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

FK_NAME = "fk_appointments_session_id_service_sessions"

CHECKS = [
    (
        "appointments",
        "ck_appointments_booking_source",
        "booking_source IS NULL OR booking_source IN ('shop', 'online', 'walk_in')",
    ),
    (
        "appointment_services",
        "ck_appointment_services_quantity_positive",
        "quantity > 0",
    ),
    (
        "appointment_services",
        "ck_appointment_services_price_non_negative",
        "price_snapshot >= 0",
    ),
    (
        "appointment_services",
        "ck_appointment_services_duration_non_negative",
        "duration_snapshot_minutes >= 0",
    ),
]


def _existing_check_names(bind, table_name: str) -> set[str]:
    return {c["name"] for c in inspect(bind).get_check_constraints(table_name)}


def _existing_fk_names(bind, table_name: str) -> set[str]:
    return {
        fk["name"]
        for fk in inspect(bind).get_foreign_keys(table_name)
        if fk.get("name")
    }


def upgrade() -> None:
    bind = op.get_bind()
    table_names = set(inspect(bind).get_table_names())

    if "appointments" in table_names:
        if "service_sessions" in table_names:
            bind.execute(
                sa.text(
                    "UPDATE appointments SET session_id = NULL "
                    "WHERE session_id IS NOT NULL "
                    "AND session_id NOT IN (SELECT id FROM service_sessions)"
                )
            )
        bind.execute(
            sa.text(
                "UPDATE appointments SET booking_source = 'shop' "
                "WHERE booking_source IS NOT NULL "
                "AND booking_source NOT IN ('shop', 'online', 'walk_in')"
            )
        )
        if FK_NAME not in _existing_fk_names(bind, "appointments"):
            with op.batch_alter_table("appointments") as batch_op:
                batch_op.create_foreign_key(
                    FK_NAME,
                    "service_sessions",
                    ["session_id"],
                    ["id"],
                )

    if "appointment_services" in table_names:
        bind.execute(
            sa.text(
                "UPDATE appointment_services SET quantity = 1 WHERE quantity <= 0"
            )
        )
        bind.execute(
            sa.text(
                "UPDATE appointment_services SET price_snapshot = 0 "
                "WHERE price_snapshot < 0"
            )
        )
        bind.execute(
            sa.text(
                "UPDATE appointment_services "
                "SET duration_snapshot_minutes = 0 "
                "WHERE duration_snapshot_minutes < 0"
            )
        )

    for table_name, constraint_name, sql in CHECKS:
        if table_name not in table_names:
            continue
        if constraint_name in _existing_check_names(bind, table_name):
            continue
        with op.batch_alter_table(table_name) as batch_op:
            batch_op.create_check_constraint(constraint_name, sql)


def downgrade() -> None:
    bind = op.get_bind()
    table_names = set(inspect(bind).get_table_names())

    for table_name, constraint_name, _sql in reversed(CHECKS):
        if table_name not in table_names:
            continue
        if constraint_name not in _existing_check_names(bind, table_name):
            continue
        with op.batch_alter_table(table_name) as batch_op:
            batch_op.drop_constraint(constraint_name, type_="check")

    if "appointments" in table_names and FK_NAME in _existing_fk_names(
        bind, "appointments"
    ):
        with op.batch_alter_table("appointments") as batch_op:
            batch_op.drop_constraint(FK_NAME, type_="foreignkey")

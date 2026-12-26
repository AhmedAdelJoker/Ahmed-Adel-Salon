"""One status vocabulary, enforced by CHECK constraints.

Revision ID: b9f1d5e6b7c2
Revises: a9f1d5e6b7c2

`appointments.status` had no constraint and at least three spellings of
"the barber is working": the POS bridge writes `in-service`, walk-in
conversion writes `in_service`, and the day-view counter filters on
`in_progress` -- so the "in service" counter read zero for bridge-created
sessions. `appointments.py` accepted 16 values, five of them synonyms.

Canonical set (10 values):

  pending, confirmed, waiting, in_progress, completed, ready_for_payment,
  done, cancelled, auto_cancelled          -- app.core.booking_enums
  no_show                                   -- app.core.booking_status
                                               RELEASED_BOOKING_STATUSES and
                                               the barber-slot partial index
                                               both treat it as a stored
                                               terminal status; the enum
                                               omits it, but excluding it
                                               would fail this migration on
                                               any existing no_show row and
                                               break the barber endpoint's
                                               no-show transition.

Synonym backfill (each mapping is one the codebase itself declares):

  in-service, in_service, in-progress -> in_progress
      (booking_enums VARIANT_MAP; booking_pos_bridge; walk_in_queue)
  ready_for_pos, at_cashier           -> ready_for_payment
      (booking_enums VARIANT_MAP; booking_pos_bridge STATUS_READY groups
       ready_for_pos with ready_for_payment)
  paid, checked_out, invoiced, closed -> done
      (booking_enums maps paid/invoiced/closed to DONE; member_public and
       reviews group checked_out with paid/done as the final state)
  scheduled -> pending, at_reception -> completed, active_board -> waiting
      (booking_enums VARIANT_MAP)

Case/whitespace variants of canonical values are lower-cased first, and
NULL/empty statuses (the column is NOT NULL in the model, so these should
not exist) fall back to the model default `pending`.

Also constrained:

  pos_shifts.status IN ('open', 'closed')
      The model default is `open` and pos_shift_service writes `closed`;
      no other writer exists.

  walk_in_queue.status IN ('waiting', 'called', 'in_service',
                           'converted', 'cancelled')
      Every value the single walk-in endpoint file writes; no other writer
      exists in app/services or app/api.

Deliberately NOT constrained: `service_sessions.status`. Writers store
`active` / `completed`, but reports.py also filters stored rows on
`completed_unpaid` / `checked_out`, so the stored vocabulary cannot be
enumerated confidently from code alone. Revisit once those legacy values
are confirmed gone.

Downgrade drops the constraints only; the synonym backfill is not reversed
(the original spelling of a rewritten row is not recoverable, and the
canonical spellings are what every reader now expects).

Endpoint code that still writes a synonym (booking_pos_bridge writes
`in-service`; PATCH /appointments/{id}/status accepts the full legacy set)
will be rejected by these constraints until it is switched to the
canonical values -- that switch is endpoint work, not schema work.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "b9f1d5e6b7c2"
down_revision = "a9f1d5e6b7c2"
branch_labels = None
depends_on = None

APPOINTMENT_STATUSES = (
    "pending",
    "confirmed",
    "waiting",
    "in_progress",
    "completed",
    "ready_for_payment",
    "done",
    "cancelled",
    "auto_cancelled",
    "no_show",
)

STATUS_SYNONYMS = {
    "in_progress": ("in-service", "in_service", "in-progress"),
    "ready_for_payment": ("ready_for_pos", "at_cashier"),
    "done": ("paid", "checked_out", "invoiced", "closed"),
    "pending": ("scheduled",),
    "completed": ("at_reception",),
    "waiting": ("active_board",),
}

POS_SHIFT_STATUSES = ("open", "closed")
WALK_IN_STATUSES = ("waiting", "called", "in_service", "converted", "cancelled")

CHECKS = (
    ("appointments", "ck_appointments_status", APPOINTMENT_STATUSES),
    ("pos_shifts", "ck_pos_shifts_status", POS_SHIFT_STATUSES),
    ("walk_in_queue", "ck_walk_in_queue_status", WALK_IN_STATUSES),
)


def _existing_checks(bind, table_name: str) -> set[str]:
    return {
        constraint["name"]
        for constraint in inspect(bind).get_check_constraints(table_name)
    }


def _quoted(values) -> str:
    return ", ".join("'" + value.replace("'", "''") + "'" for value in values)


def upgrade() -> None:
    bind = op.get_bind()
    table_names = set(inspect(bind).get_table_names())

    if "appointments" in table_names:
        # NULL/empty -> model default, then case-normalise canonical values,
        # then fold synonyms. Order matters: lower(trim(...)) first makes
        # 'In-Service' land on the synonym map below.
        op.execute(
            "UPDATE appointments SET status = 'pending' "
            "WHERE status IS NULL OR TRIM(status) = ''"
        )
        op.execute(
            "UPDATE appointments SET status = LOWER(TRIM(status)) "
            f"WHERE LOWER(TRIM(status)) IN ({_quoted(APPOINTMENT_STATUSES)})"
        )
        for canonical, synonyms in STATUS_SYNONYMS.items():
            bind.execute(
                sa.text(
                    "UPDATE appointments SET status = :canonical "
                    f"WHERE LOWER(TRIM(status)) IN ({_quoted(synonyms)})"
                ),
                {"canonical": canonical},
            )

    for table_name, constraint_name, values in CHECKS:
        if table_name not in table_names:
            continue
        if constraint_name in _existing_checks(bind, table_name):
            continue
        with op.batch_alter_table(table_name) as batch_op:
            batch_op.create_check_constraint(
                constraint_name,
                f"status IN ({_quoted(values)})",
            )


def downgrade() -> None:
    bind = op.get_bind()
    table_names = set(inspect(bind).get_table_names())
    for table_name, constraint_name, _values in reversed(CHECKS):
        if table_name not in table_names:
            continue
        if constraint_name not in _existing_checks(bind, table_name):
            continue
        with op.batch_alter_table(table_name) as batch_op:
            batch_op.drop_constraint(constraint_name, type_="check")

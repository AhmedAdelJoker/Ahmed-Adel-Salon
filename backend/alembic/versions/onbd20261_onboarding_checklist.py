"""Employee onboarding checklist table + backfill from job titles.

Creates `employee_onboarding_steps` and snapshots each existing employee's
template (service-provider titles also come from the app-side constant —
duplicated here on purpose: migrations must not import moving app code).
The app-side `ensure_onboarding_checklist` covers anyone the backfill
cannot reach, so this stays a convenience, not a correctness requirement.

Revision ID: onbd20261
Revises: svcver20261
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect


revision = "onbd20261"
down_revision = "svcver20261"
branch_labels = None
depends_on = None


_COMMON = [
    ("contract_signed", "نسخة العقد الموقعة", "Signed contract copy"),
    ("national_id_copy", "صورة الرقم القومي", "National ID copy"),
]
_SERVICE_PROVIDER = [
    ("health_certificate", "الشهادة الصحية", "Health certificate"),
    ("tools_kit", "استلام عدة العمل", "Tools kit received"),
    ("first_shadow_shift", "أول وردية تدريبية مجاورة لخبير", "First shadow shift with a senior"),
]
_ASSISTANT = [("supervisor_intro", "التعريف بالمشرف المباشر", "Supervisor introduction")]
_FRONT_DESK = [
    ("pos_training", "تدريب على الكاشير والحجوزات", "POS and bookings training"),
    ("cash_policy_signed", "التوقيع على سياسة العهدة والخصومات", "Signed cash-handling and discount policy"),
]
_ADMIN = [
    ("system_permissions_review", "مراجعة صلاحيات النظام", "System permissions reviewed"),
    ("daily_reports_walkthrough", "جولة على التقارير اليومية", "Daily reports walkthrough"),
]
# Mirrors app.core.employee_rules.SERVICE_PROVIDER_JOB_TITLES at the time.
_SERVICE_PROVIDER_TITLES = {
    "barber",
    "hairstylist",
    "colorist",
    "esthetician",
    "nail_technician",
}


def _steps_for_job(job_title) -> list[tuple[str, str, str]]:
    title = (job_title or "").strip().lower()
    steps = list(_COMMON)
    if title == "barber_assistant":
        steps += _ASSISTANT + _SERVICE_PROVIDER
    elif title in _SERVICE_PROVIDER_TITLES:
        steps += _SERVICE_PROVIDER
    elif title in {"cashier", "receptionist"}:
        steps += _FRONT_DESK
    elif title in {"owner", "manager", "admin", "accountant"}:
        steps += _ADMIN
    return steps


def upgrade() -> None:
    bind = op.get_bind()
    tables = set(inspect(bind).get_table_names())
    if "employee_onboarding_steps" not in tables:
        op.create_table(
            "employee_onboarding_steps",
            sa.Column("id", sa.Integer(), nullable=False),
            sa.Column("employee_id", sa.Integer(), nullable=False),
            sa.Column("step_key", sa.String(length=60), nullable=False),
            sa.Column("title_ar", sa.String(length=255), nullable=False),
            sa.Column("title_en", sa.String(length=255), nullable=False),
            sa.Column("position", sa.Integer(), nullable=False),
            sa.Column("status", sa.String(length=20), nullable=False),
            sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("completed_by_id", sa.Integer(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.ForeignKeyConstraint(["employee_id"], ["employees.id"], ondelete="CASCADE"),
            sa.ForeignKeyConstraint(["completed_by_id"], ["users.id"]),
            sa.PrimaryKeyConstraint("id"),
            sa.UniqueConstraint("employee_id", "step_key", name="uq_onboarding_employee_step"),
        )
        op.create_index("ix_onboarding_employee_position", "employee_onboarding_steps", ["employee_id", "position"])
        op.create_index("ix_employee_onboarding_steps_employee_id", "employee_onboarding_steps", ["employee_id"])
        op.create_index("ix_employee_onboarding_steps_completed_by_id", "employee_onboarding_steps", ["completed_by_id"])

    if "employees" not in tables:
        return
    already = {
        row[0]
        for row in bind.execute(sa.text("SELECT DISTINCT employee_id FROM employee_onboarding_steps")).fetchall()
    }
    insert_sql = sa.text(
        "INSERT INTO employee_onboarding_steps "
        "(employee_id, step_key, title_ar, title_en, position, status) "
        "VALUES (:employee_id, :step_key, :title_ar, :title_en, :position, 'pending')"
    )
    employees = bind.execute(sa.text("SELECT id, job_title FROM employees")).fetchall()
    inserted = 0
    for employee_id, job_title in employees:
        if employee_id in already:
            continue
        for index, (key, title_ar, title_en) in enumerate(_steps_for_job(job_title)):
            bind.execute(
                insert_sql,
                {
                    "employee_id": employee_id,
                    "step_key": key,
                    "title_ar": title_ar,
                    "title_en": title_en,
                    "position": index + 1,
                },
            )
            inserted += 1
    if inserted:
        print(f"  + backfilled {inserted} employee_onboarding_steps row(s)")


def downgrade() -> None:
    bind = op.get_bind()
    if "employee_onboarding_steps" in set(inspect(bind).get_table_names()):
        op.drop_table("employee_onboarding_steps")

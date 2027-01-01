"""Employee onboarding checklists: templates per job category, rows per hire.

The HR wizard guides *data entry* at creation time; this service tracks the
things that still have to physically happen afterwards (signed contract
copy in hand, health certificate filed, first shadow shift done). Steps are
snapshotted onto the employee when their checklist is first opened, so
template wording can evolve without rewriting anyone's history.
"""

from typing import Optional

from sqlalchemy.orm import Session

from app.core.clock import utc_now_naive
from app.core.employee_rules import SERVICE_PROVIDER_JOB_TITLES
from app.models.employee import Employee
from app.models.onboarding import EmployeeOnboardingStep
from app.models.user import User

# (step_key, title_ar, title_en) — every hire, whatever the role.
_COMMON_STEPS = [
    ("contract_signed", "نسخة العقد الموقعة", "Signed contract copy"),
    ("national_id_copy", "صورة الرقم القومي", "National ID copy"),
]
_SERVICE_PROVIDER_STEPS = [
    ("health_certificate", "الشهادة الصحية", "Health certificate"),
    ("tools_kit", "استلام عدة العمل", "Tools kit received"),
    ("first_shadow_shift", "أول وردية تدريبية مجاورة لخبير", "First shadow shift with a senior"),
    ("uniform_received", "استلام زي العمل", "Uniform received"),
]
_ASSISTANT_STEPS = [
    ("supervisor_intro", "التعريف بالمشرف المباشر", "Supervisor introduction"),
]
_FRONT_DESK_STEPS = [
    ("pos_training", "تدريب على الكاشير والحجوزات", "POS and bookings training"),
    ("cash_policy_signed", "التوقيع على سياسة العهدة والخصومات", "Signed cash-handling and discount policy"),
]
_ADMIN_STEPS = [
    ("system_permissions_review", "مراجعة صلاحيات النظام", "System permissions reviewed"),
    ("daily_reports_walkthrough", "جولة على التقارير اليومية", "Daily reports walkthrough"),
]

VALID_STEP_STATUSES = ("pending", "done", "skipped")


def steps_for_job(job_title: Optional[str]) -> list[tuple[str, str, str]]:
    """The ordered checklist template for a job title."""
    title = (job_title or "").strip().lower()
    steps = list(_COMMON_STEPS)
    if title == "barber_assistant":
        steps += _ASSISTANT_STEPS + _SERVICE_PROVIDER_STEPS
    elif title in SERVICE_PROVIDER_JOB_TITLES:
        steps += _SERVICE_PROVIDER_STEPS
    elif title in {"cashier", "receptionist"}:
        steps += _FRONT_DESK_STEPS
    elif title in {"owner", "manager", "admin", "accountant"}:
        steps += _ADMIN_STEPS
    return steps


def ensure_onboarding_checklist(
    db: Session, employee: Employee
) -> list[EmployeeOnboardingStep]:
    """Return the employee's steps, creating them from the template if absent.

    Idempotent: the unique (employee, step_key) constraint is the backstop,
    the existence check is the fast path. Callers that mutate on read (the
    GET endpoint) commit after ensuring.
    """
    existing = (
        db.query(EmployeeOnboardingStep)
        .filter(EmployeeOnboardingStep.employee_id == employee.id)
        .order_by(EmployeeOnboardingStep.position.asc(), EmployeeOnboardingStep.id.asc())
        .all()
    )
    if existing:
        return existing
    rows = [
        EmployeeOnboardingStep(
            employee_id=employee.id,
            step_key=key,
            title_ar=title_ar,
            title_en=title_en,
            position=index + 1,
            status="pending",
        )
        for index, (key, title_ar, title_en) in enumerate(steps_for_job(employee.job_title))
    ]
    db.add_all(rows)
    db.flush()
    return rows


def set_onboarding_step_status(
    db: Session,
    step: EmployeeOnboardingStep,
    status: str,
    actor: User,
) -> EmployeeOnboardingStep:
    step.status = status
    if status == "done":
        step.completed_at = utc_now_naive()
        step.completed_by_id = actor.id
    else:
        step.completed_at = None
        step.completed_by_id = None
    db.commit()
    db.refresh(step)
    return step

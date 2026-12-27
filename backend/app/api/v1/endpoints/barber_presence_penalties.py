"""Penalty endpoints: list, manual create, PIN-gated waive/edit, absence
backfill. Mounted by the barber_presence facade."""

import re
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from app.db.session import get_db
from app.api.deps import require_any_staff, require_owner_manager_or_accountant
from app.api.v1.endpoints.barber_presence_common import _employee_id_for_user
from app.schemas.attendance import (
    ComputeAbsenceRequest,
    ManualPenaltyRequest,
    PenaltyPatchRequest,
)
from app.core.rate_limit import rate_limit
from app.core.security import verify_password
from app.core.clock import salon_now, utc_now_naive
from app.models.business_settings import BusinessSettings
from app.models.employee import Employee
from app.models.employee_presence_log import AttendancePenalty
from app.models.month_closure import MonthClosure
from app.models.user import User
from app.services.activity_log_service import log_activity
from app.services.attendance_service import (
    attendance_policy as _attendance_policy,
    month_is_locked,
)

router = APIRouter(prefix="/barber-presence", tags=["Attendance"])

PIN_LOCKOUT_MAX_FAILURES = 5
PIN_LOCKOUT_MINUTES = 15


def _lock_expiry_naive(value):
    if value is None:
        return None
    if value.tzinfo is not None:
        return value.astimezone(timezone.utc).replace(tzinfo=None)
    return value


def _verify_penalty_pin(db: Session, settings, pin: str) -> bool:
    """Verify the cancellation PIN with brute-force lockout.

    Returns True on success (clearing the failure counter), False on a
    wrong PIN (counter incremented — the caller's activity-log write
    commits it). Raises 429 while a lockout from earlier failures is
    still active, even for the correct PIN.
    """
    locked_until = _lock_expiry_naive(
        getattr(settings, "penalty_pin_locked_until", None)
    )
    if locked_until is not None and utc_now_naive() < locked_until:
        raise HTTPException(
            status_code=429,
            detail="تم قفل رقم الإلغاء مؤقتًا بسبب محاولات خاطئة متعددة. حاول بعد قليل.",
        )
    if verify_password(pin, settings.penalty_cancel_pin_hash):
        if getattr(settings, "penalty_pin_failed_attempts", 0) or locked_until is not None:
            settings.penalty_pin_failed_attempts = 0
            settings.penalty_pin_locked_until = None
            db.commit()
        return True
    settings.penalty_pin_failed_attempts = (
        int(getattr(settings, "penalty_pin_failed_attempts", 0) or 0) + 1
    )
    if settings.penalty_pin_failed_attempts >= PIN_LOCKOUT_MAX_FAILURES:
        settings.penalty_pin_locked_until = utc_now_naive() + timedelta(
            minutes=PIN_LOCKOUT_MINUTES
        )
        settings.penalty_pin_failed_attempts = 0
    return False

@router.patch(
    "/penalties/{penalty_id}",
    dependencies=[Depends(rate_limit("penalty_waive", max_requests=10, window_seconds=60))],
)
def set_penalty_excused(
    penalty_id: int,
    payload: PenaltyPatchRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    """إعفاء الجزاء أو تعديل قيمته — يتطلب رقم إلغاء من 4 أرقام.

    عمليات:
    - is_excused=true → إعفاء نهائي (irreversible) كما هو.
    - amount=<number> → تعديل قيمة جزاء مفتوح (غير معفي، غير مقفول) —
      العملية reversible وبسجل نشاط.

    الشهر المقفول في الأرشيف (month_closures) مجمّد تماماً: لا إضافة،
    لا إعفاء، ولا تعديل قيمة.
    """
    penalty = db.query(AttendancePenalty).filter(AttendancePenalty.id == penalty_id).first()
    if not penalty:
        raise HTTPException(status_code=404, detail="الجزاء غير موجود")

    amount_payload = payload.amount
    waive_payload = payload.is_excused

    if amount_payload is not None and waive_payload is not None:
        raise HTTPException(status_code=400, detail="أرسل amount أو is_excused فقط — لا الاثنين معاً")

    if amount_payload is not None:
        # --- Manual amount override (editable, audited) ---
        if month_is_locked(db, penalty.date):
            raise HTTPException(
                status_code=409,
                detail=f"شهر {penalty.date.strftime('%Y-%m')} مقفول في الأرشيف — لا يمكن تعديل الجزاءات عليه",
            )
        if penalty.is_excused:
            raise HTTPException(status_code=409, detail="الجزاء مُعفى — لا يمكن تعديل قيمته")

        try:
            new_amount = Decimal(str(amount_payload))
        except Exception:
            raise HTTPException(status_code=422, detail="قيمة الجزاء يجب أن تكون رقماً") from None
        if new_amount < 0 or new_amount > Decimal("100000"):
            raise HTTPException(status_code=422, detail="قيمة الجزاء يجب أن تكون بين 0 و 100000")

        pin = payload.pin
        if not isinstance(pin, str) or len(pin) not in (4, 6) or not pin.isdigit():
            raise HTTPException(status_code=400, detail="رقم الإلغاء يجب أن يكون 4 أو 6 أرقام")

        settings = db.query(BusinessSettings).first()
        if not settings or not settings.penalty_cancel_pin_hash:
            raise HTTPException(status_code=409, detail="رقم الإلغاء غير مضبوط — اضبطه من إعدادات الحضور أولاً")

        if not _verify_penalty_pin(db, settings, pin):
            log_activity(
                db,
                user_id=current_user.id,
                action="PENALTY_EDIT_FAILED",
                entity_type="AttendancePenalty",
                entity_id=str(penalty.id),
                description=f"محاولة تعديل جزاء #{penalty.id} برقم غير صحيح",
            )
            raise HTTPException(status_code=403, detail="رقم الإلغاء غير صحيح")

        old_amount = penalty.penalty_amount
        penalty.penalty_amount = new_amount
        db.commit()
        db.refresh(penalty)

        employee = db.query(Employee).filter(Employee.id == penalty.employee_id).first()
        log_activity(
            db,
            user_id=current_user.id,
            action="EDIT_PENALTY_AMOUNT",
            entity_type="AttendancePenalty",
            entity_id=str(penalty.id),
            description=(
                f"تعديل قيمة جزاء #{penalty.id} للموظف "
                f"{employee.full_name if employee else penalty.employee_id}: "
                f"{old_amount} ← {new_amount}"
            ),
        )

        return {
            "id": penalty.id,
            "penalty_amount": float(penalty.penalty_amount or 0),
            "message": "تم تعديل قيمة الجزاء",
        }

    is_excused = waive_payload
    if is_excused is not True:
        # No un-waiving exists. A waiver that can be undone is not a waiver.
        raise HTTPException(status_code=409, detail="الإعفاء نهائي ولا يمكن التراجع عنه")

    if month_is_locked(db, penalty.date):
        raise HTTPException(
            status_code=409,
            detail=f"شهر {penalty.date.strftime('%Y-%m')} مقفول في الأرشيف — لا يمكن تعديل الجزاءات عليه",
        )

    if penalty.is_excused:
        raise HTTPException(status_code=409, detail="الجزاء مُعفى بالفعل")

    pin = payload.pin
    if not isinstance(pin, str) or len(pin) not in (4, 6) or not pin.isdigit():
        raise HTTPException(status_code=400, detail="رقم الإلغاء يجب أن يكون 4 أو 6 أرقام")

    settings = db.query(BusinessSettings).first()
    if not settings or not settings.penalty_cancel_pin_hash:
        raise HTTPException(status_code=409, detail="رقم الإلغاء غير مضبوط — اضبطه من إعدادات الحضور أولاً")

    if not _verify_penalty_pin(db, settings, pin):
        log_activity(
            db,
            user_id=current_user.id,
            action="PENALTY_WAIVE_FAILED",
            entity_type="AttendancePenalty",
            entity_id=str(penalty.id),
            description=f"محاولة إلغاء جزاء برقم غير صحيح (الجزاء #{penalty.id})",
        )
        raise HTTPException(status_code=403, detail="رقم الإلغاء غير صحيح")

    penalty.is_excused = True
    db.commit()
    db.refresh(penalty)

    employee = db.query(Employee).filter(Employee.id == penalty.employee_id).first()
    log_activity(
        db,
        user_id=current_user.id,
        action="EXCUSE_PENALTY",
        entity_type="AttendancePenalty",
        entity_id=str(penalty.id),
        description=(
            f"إعفاء نهائي للموظف {employee.full_name if employee else penalty.employee_id}"
            f" — جزاء #{penalty.id} بقيمة {penalty.penalty_amount} ج"
        ),
    )

    return {
        "id": penalty.id,
        "is_excused": True,
        "penalty_amount": float(penalty.penalty_amount or 0),
        "message": "تم إعفاء الجزاء نهائياً",
    }


@router.post(
    "/penalties/compute-absence",
    dependencies=[Depends(rate_limit("absence_compute", max_requests=5, window_seconds=60))],
)
def compute_absence_penalties(
    payload: ComputeAbsenceRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    """Manual backfill for the absence detector.

    The automatic path runs inside /payroll/calculate; this endpoint lets a
    manager trigger the same generator from the penalties tab for any month —
    typically to backfill the current month on day N without running payroll.
    Idempotent by (employee, date, source="absence").
    """
    from app.services.absence_service import ensure_absence_penalties

    month_raw = str(payload.month or "").strip()
    if not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", month_raw):
        raise HTTPException(status_code=422, detail="month يجب أن يكون بصيغة YYYY-MM")
    year, month = int(month_raw[:4]), int(month_raw[5:7])

    today = salon_now().date()
    if (year, month) < (today.year, today.month):
        raise HTTPException(
            status_code=409,
            detail=f"شهر {month_raw} مقفول في الأرشيف — لا يمكن إضافة جزاءات عليه",
        )

    summary = ensure_absence_penalties(
        db,
        year=year,
        month=month,
        created_by_user_id=current_user.id,
    )

    # Management visibility for a money-affecting backfill. Best-effort
    # like the late-punch notifications: never fail the computation, and
    # stay silent when the idempotent re-run created nothing.
    created_count = int(summary.get("created") or 0)
    if created_count > 0:
        try:
            from app.services.notification_service import create_notification

            managers = (
                db.query(User)
                .filter(User.is_active.is_(True))
                .filter(func.lower(User.role).in_(["owner", "admin", "manager"]))
                .all()
            )
            for mgr in managers:
                create_notification(
                    db,
                    user_id=mgr.id,
                    title="حساب غياب",
                    message=f"تم إنشاء {created_count} جزاء غياب لشهر {month_raw}",
                    commit=False,
                )
            if managers:
                db.commit()
        except Exception:
            db.rollback()

    return {"month": month_raw, **summary}


@router.get("/penalties")
def list_penalties(
    start_date: Optional[date] = Query(None),
    end_date: Optional[date] = Query(None),
    employee_id: Optional[int] = Query(None),
    scope: str = Query("open", pattern="^(open|archive|all)$"),
    limit: int = Query(500, ge=1, le=5000),
    # Opt-in server pagination: when `page` is given the response becomes
    # an envelope {items,total,page,page_size,total_pages,totals}; without
    # it the legacy bare-array shape is preserved for existing callers.
    page: Optional[int] = Query(None, ge=1),
    page_size: int = Query(100, ge=1, le=5000),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    """قائمة الجزاءات المسجلة — حضور/حالات تأخير.

    scope:
    - "open" (default): current month only — everything before the calendar
      month rolls forward is archived and moved to the archive tab.
    - "archive": only archived months (read-only, not editable).
    - "all": every penalty ever recorded.
    """
    # Scope: management/accountant see the register; a barber sees only
    # their own penalties (self-service transparency — the same scoping the
    # leaves endpoints already apply); other staff roles keep no access.
    role = (current_user.role or "").lower()
    if role == "barber":
        own_id = _employee_id_for_user(current_user)
        if own_id is None:
            raise HTTPException(status_code=403, detail="ليس لديك صلاحية")
        employee_id = own_id
    elif role not in ("owner", "admin", "manager", "accountant"):
        raise HTTPException(status_code=403, detail="ليس لديك صلاحية")

    query = (
        db.query(AttendancePenalty)
        .options(joinedload(AttendancePenalty.employee))
    )
    if start_date:
        query = query.filter(AttendancePenalty.date >= start_date)
    if end_date:
        query = query.filter(AttendancePenalty.date <= end_date)
    if employee_id:
        query = query.filter(AttendancePenalty.employee_id == employee_id)

    # No SQL limit here: scope filtering happens below, and slicing before
    # it used to let archived rows consume the legacy limit budget.
    rows = query.order_by(AttendancePenalty.date.desc(), AttendancePenalty.id.desc()).all()

    today = salon_now().date()
    explicit_locked = {
        f"{row.year:04d}-{row.month:02d}" for row in db.query(MonthClosure).all()
    }

    def is_archived(day: date) -> bool:
        if (day.year, day.month) < (today.year, today.month):
            return True
        return f"{day.year:04d}-{day.month:02d}" in explicit_locked

    filtered = []
    for row in rows:
        arch = is_archived(row.date)
        if scope == "open" and arch:
            continue
        if scope == "archive" and not arch:
            continue
        filtered.append((row, arch))

    def serialize(row, arch):
        return {
            "id": row.id,
            "employee_id": row.employee_id,
            "employee_name": row.employee.full_name if row.employee else "موظف غير معروف",
            "date": str(row.date),
            "late_minutes": int(row.late_minutes or 0),
            "reason": row.reason,
            "penalty_amount": float(row.penalty_amount or 0),
            "is_excused": bool(row.is_excused),
            "source": row.source or "auto",
            "locked": arch,
            "created_at": row.created_at.isoformat() if row.created_at else None,
        }

    if page is None:
        return [serialize(row, arch) for row, arch in filtered[:limit]]

    total = len(filtered)
    totals = {
        "count": total,
        "amount": round(
            sum(
                float(r.penalty_amount or 0)
                for r, _arch in filtered
                if not r.is_excused
            ),
            2,
        ),
        "waived": sum(1 for r, _arch in filtered if r.is_excused),
    }
    start = (page - 1) * page_size
    return {
        "items": [serialize(r, a) for r, a in filtered[start : start + page_size]],
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": (total + page_size - 1) // page_size if page_size else 1,
        "totals": totals,
    }


@router.get("/penalty-months")
def get_penalty_months(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    """Gate data for the penalties tab: configured PIN + locked months.

    The frontend uses this to disable the waiver action (PIN missing) and to
    show which months are frozen by the archive month-closure. Auto-lock now
    applies: any month before the current month is implicitly locked.
    """
    settings = db.query(BusinessSettings).first()
    today = salon_now().date()
    explicit = [
        f"{row.year:04d}-{row.month:02d}"
        for row in db.query(MonthClosure).order_by(MonthClosure.year.desc(), MonthClosure.month.desc()).all()
    ]
    # Past months are implicitly locked — at most 24 months of history are
    # returned, further back has no business in this tab.
    past = []
    year, month = today.year, today.month  # copy
    for _ in range(24):
        month -= 1
        if month == 0:
            month = 12
            year -= 1
        past.append(f"{year:04d}-{month:02d}")
    return {
        "pin_configured": bool(settings and settings.penalty_cancel_pin_hash),
        "locked_months": sorted(set(explicit) | set(past), reverse=True),
    }


@router.post("/penalties")
def create_manual_penalty(
    payload: ManualPenaltyRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    """إضافة جزاء يدوي من المدير/المالك — مع سبب إلزامي.

    يُستخدم للجزاءات غير المتعلقة بالبصمة: كسر قاعدة، سلوك، غياب بدون إذن.
    المبلغ: يُؤخذ كما هو إن أُرسل، أو يُحسب minutes × سعر الإعدادات إن أُرسلت
    دقائق التأخير فقط.
    """
    employee_id = payload.employee_id
    reason = str(payload.reason or "").strip()
    if not employee_id:
        raise HTTPException(status_code=400, detail="الموظف مطلوب")
    if len(reason) < 2:
        raise HTTPException(status_code=400, detail="السبب مطلوب (حرفان على الأقل)")

    employee = db.query(Employee).filter(Employee.id == employee_id).first()
    if not employee:
        raise HTTPException(status_code=404, detail="الموظف غير موجود")

    late_minutes = 0
    try:
        if payload.late_minutes is not None:
            late_minutes = int(payload.late_minutes)
    except (TypeError, ValueError):
        raise HTTPException(status_code=422, detail="دقائق التأخير يجب أن تكون رقماً") from None
    if late_minutes < 0 or late_minutes > 24 * 60:
        raise HTTPException(status_code=422, detail="دقائق التأخير يجب أن تكون بين 0 و 1440")

    amount: Optional[float] = None
    try:
        if payload.penalty_amount is not None:
            amount = float(payload.penalty_amount)
    except (TypeError, ValueError):
        raise HTTPException(status_code=422, detail="قيمة الجزاء يجب أن تكون رقماً") from None

    if amount is None:
        if late_minutes > 0:
            amount = round(late_minutes * _attendance_policy(db)["late_penalty_per_minute"], 2)
        else:
            raise HTTPException(
                status_code=422,
                detail="أدخل قيمة الجزاء، أو دقائق التأخير ليُحسب المبلغ تلقائياً",
            )
    if amount <= 0 or amount > 100000:
        raise HTTPException(status_code=422, detail="قيمة الجزاء يجب أن تكون بين 0.01 و 100000")

    penalty_date = salon_now().date()
    raw_date = payload.date
    if raw_date:
        try:
            penalty_date = date.fromisoformat(str(raw_date))
        except ValueError:
            raise HTTPException(status_code=422, detail="التاريخ يجب أن يكون بصيغة YYYY-MM-DD") from None

    if penalty_date < salon_now().date():
        raise HTTPException(
            status_code=409,
            detail="لا يمكن إضافة جزاء ليوم مضى — الأيام الماضية تُحتسب تلقائياً من النظام (بصمة أو غياباً)",
        )

    if month_is_locked(db, penalty_date):
        raise HTTPException(
            status_code=409,
            detail=f"شهر {penalty_date.strftime('%Y-%m')} مقفول في الأرشيف — لا يمكن إضافة جزاءات عليه",
        )

    penalty = AttendancePenalty(
        employee_id=int(employee_id),
        date=penalty_date,
        late_minutes=late_minutes,
        reason=reason,
        penalty_amount=amount,
        is_excused=False,
        source="manual",
    )
    db.add(penalty)
    db.commit()
    db.refresh(penalty)

    log_activity(
        db,
        user_id=current_user.id,
        action="MANUAL_PENALTY",
        entity_type="AttendancePenalty",
        entity_id=str(penalty.id),
        description=f"جزاء يدوي {amount} ج للموظف {employee.full_name}: {reason}",
    )

    return {
        "id": penalty.id,
        "employee_id": penalty.employee_id,
        "employee_name": employee.full_name,
        "date": str(penalty.date),
        "late_minutes": int(penalty.late_minutes or 0),
        "reason": penalty.reason,
        "penalty_amount": float(penalty.penalty_amount or 0),
        "is_excused": penalty.is_excused,
        "source": penalty.source,
        "message": "تم تسجيل الجزاء",
    }

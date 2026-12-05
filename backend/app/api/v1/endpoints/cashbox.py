from datetime import datetime, timedelta
from decimal import Decimal
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from sqlalchemy import case, or_, func
from app.api import deps
from app.schemas.cashbox import CashboxMonthApproveRequest
from app.schemas.core_business import CashTransactionCreate, CashTransactionOut, DashboardCoreSummary
from app.crud.core_business import (
    _resolve_period_bounds_utc,
    create_audit_log,
    create_cash_transaction,
    get_cash_balance,
    get_dashboard_core_summary,
    reverse_cashbox_delta,
)
from app.core.locking import supports_row_lock
from app.services.expense_governance import ensure_month_open
from app.services import cashbox_monthly_service
from app.services.cashbox_monthly_service import (
    CashboxMonthAlreadyApproved,
    CashboxMonthError,
    CashboxMonthNotClosed,
)
from app.models.cash_transaction import CashTransaction
from app.models.business_settings import BusinessSettings
from app.models.shop_settings import ShopSettings
from app.models.user import User
from app.services.pdf_service import generate_cash_receipt_pdf
from app.core.clock import salon_day_bounds_utc, salon_now, utc_to_salon_naive
from app.core.rate_limit import rate_limit

router = APIRouter(prefix="/cashbox", tags=["cashbox"])


@router.get("/balance")
def cashbox_balance(
    payment_method: Optional[str] = Query(None),
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.require_cashier_manager_owner)
):
    # payment_method: cash | non_cash | all | card | bank_transfer | wallet
    pm = payment_method or "all"
    if pm == "all":
        pm = None
    return {
        "balance": get_cash_balance(db),
        "cash_balance": get_cash_balance(db, payment_method="cash"),
        "non_cash_balance": get_cash_balance(db, payment_method="non_cash"),
        "filtered_balance": get_cash_balance(db, payment_method=pm) if pm else get_cash_balance(db),
    }


@router.get("/summary", response_model=DashboardCoreSummary)
def cashbox_summary(
    period: Optional[str] = Query(None, description="day/week/month/year/all"),
    from_date: Optional[str] = Query(None),
    to_date: Optional[str] = Query(None),
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.require_cashier_manager_owner)
):
    """خزنة مركزية ديناميكية — تدعم فلترة المدة (يوم/أسبوع/شهر/سنة/مخصص)."""
    return get_dashboard_core_summary(db, period=period, from_date=from_date, to_date=to_date)


def _build_stats(db: Session, period, from_date, to_date) -> dict:
    """Aggregated stats: 7-day trend + breakdown + cash vs non-cash.

    Uses salon-local day boundaries (converted to UTC bounds) so results remain
    correct around local midnight. The breakdown and payment-method split are
    filtered by the same period as the summary. Phase 1: extracted from the
    /stats endpoint so /overview can serve the whole header in one call,
    and every accumulation is Decimal (no float drift on the money path).
    """
    summary = get_dashboard_core_summary(db, period=period, from_date=from_date, to_date=to_date)

    today = salon_now().date()
    trend_start = today - timedelta(days=6)
    trend_start_dt, _ = salon_day_bounds_utc(trend_start)
    _, trend_end_dt = salon_day_bounds_utc(today)

    trend_rows = (
        db.query(
            CashTransaction.transaction_date,
            CashTransaction.direction,
            CashTransaction.payment_method,
            CashTransaction.amount,
        )
        .filter(
            CashTransaction.is_voided == 0,
            CashTransaction.transaction_date >= trend_start_dt,
            CashTransaction.transaction_date <= trend_end_dt,
        )
        .all()
    )
    by_day: dict[str, dict[str, Decimal]] = {}
    for tx_dt, direction, payment_method, amount in trend_rows:
        if tx_dt is None:
            continue
        day_key = utc_to_salon_naive(tx_dt).date().isoformat()
        bucket = by_day.setdefault(
            day_key,
            {"in": Decimal("0"), "out": Decimal("0"), "cash_in": Decimal("0")},
        )
        amt = Decimal(str(amount or 0))
        if str(direction) == "in":
            bucket["in"] += amt
            if str(payment_method or "cash") == "cash":
                bucket["cash_in"] += amt
        elif str(direction) == "out":
            bucket["out"] += amt

    day_names = ["الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت", "الأحد"]
    trend = []
    for offset in range(6, -1, -1):
        day = today - timedelta(days=offset)
        key = day.isoformat()
        pair = by_day.get(
            key,
            {"in": Decimal("0"), "out": Decimal("0"), "cash_in": Decimal("0")},
        )
        day_in = pair.get("in", Decimal("0"))
        day_out = pair.get("out", Decimal("0"))
        cash_in = pair.get("cash_in", Decimal("0"))
        trend.append({
            "date": key,
            "label": day_names[day.weekday()],
            "in": day_in,
            "out": day_out,
            "net": day_in - day_out,
            "cash_in": cash_in,
            "non_cash_in": day_in - cash_in,
        })

    period_start_dt, period_end_dt, _, _, _ = _resolve_period_bounds_utc(period, from_date, to_date)

    def _type_totals(direction: str):
        q = db.query(
            CashTransaction.type, func.sum(CashTransaction.amount).label("total")
        ).filter(
            CashTransaction.is_voided == 0,
            CashTransaction.direction == direction,
        )
        if period_start_dt and period_end_dt:
            q = q.filter(
                CashTransaction.transaction_date >= period_start_dt,
                CashTransaction.transaction_date <= period_end_dt,
            )
        return [
            {"type": r.type, "value": Decimal(str(r.total or 0)).quantize(Decimal("0.01"))}
            for r in q.group_by(CashTransaction.type).all()
        ]

    breakdown_in = _type_totals("in")
    breakdown_out = _type_totals("out")
    breakdown = list(breakdown_in)

    pm_query = db.query(
        CashTransaction.payment_method, func.sum(CashTransaction.amount).label("total")
    ).filter(
        CashTransaction.is_voided == 0,
        CashTransaction.direction == "in",
    )
    if period_start_dt and period_end_dt:
        pm_query = pm_query.filter(
            CashTransaction.transaction_date >= period_start_dt,
            CashTransaction.transaction_date <= period_end_dt,
        )
    pm_rows = pm_query.group_by(CashTransaction.payment_method).all()
    by_method = [
        {"method": (r.payment_method or "cash"), "value": Decimal(str(r.total or 0)).quantize(Decimal("0.01"))}
        for r in pm_rows
    ]

    drawer = {"balance": summary.get("drawer_balance", 0), "open_shifts": summary.get("drawer_open_shifts", 0)}

    return {
        "summary": summary,
        "trend": trend,
        "breakdown": breakdown,
        "breakdown_in": breakdown_in,
        "breakdown_out": breakdown_out,
        "by_method": by_method,
        "drawer": drawer,
    }


@router.get("/stats")
def cashbox_stats(
    period: Optional[str] = Query(None, description="day/week/month/year/all"),
    from_date: Optional[str] = Query(None),
    to_date: Optional[str] = Query(None),
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.require_cashier_manager_owner)
):
    return _build_stats(db, period, from_date, to_date)


def _build_insights(db: Session, days: int) -> dict:
    """Last-days ledger pulse for the cashbox screen.

    Buckets by salon-local day (UTC bounds) to avoid midnight misattribution.
    Phase 1: Decimal accumulation throughout (was float sums over the
    whole window).
    """
    today = salon_now().date()
    since_day = today - timedelta(days=days - 1)
    since_dt, _ = salon_day_bounds_utc(since_day)
    _, end_dt = salon_day_bounds_utc(today)

    tx_rows = (
        db.query(
            CashTransaction.transaction_date,
            CashTransaction.direction,
            CashTransaction.amount,
        )
        .filter(
            CashTransaction.is_voided == 0,
            CashTransaction.transaction_date >= since_dt,
            CashTransaction.transaction_date <= end_dt,
        )
        .all()
    )

    by_day: dict[str, dict[str, Decimal | int]] = {}
    total_in = Decimal("0")
    total_out = Decimal("0")
    moves_in = 0
    moves_out = 0
    for tx_dt, direction, amount in tx_rows:
        if tx_dt is None:
            continue
        day_key = utc_to_salon_naive(tx_dt).date().isoformat()
        bucket = by_day.setdefault(day_key, {"net": Decimal("0"), "moves_in": 0, "moves_out": 0})
        amt = Decimal(str(amount or 0))
        if str(direction) == "in":
            total_in += amt
            moves_in += 1
            bucket["net"] = Decimal(str(bucket["net"])) + amt
            bucket["moves_in"] = int(bucket["moves_in"]) + 1
        elif str(direction) == "out":
            total_out += amt
            moves_out += 1
            bucket["net"] = Decimal(str(bucket["net"])) - amt
            bucket["moves_out"] = int(bucket["moves_out"]) + 1

    series = [
        {
            "day": day_key,
            "net": bucket["net"],
            "moves_in": int(bucket["moves_in"]),
            "moves_out": int(bucket["moves_out"]),
        }
        for day_key, bucket in sorted(by_day.items())
    ]
    net = total_in - total_out
    best_day = max(series, key=lambda item: item["net"]) if series else None
    worst_day = min(series, key=lambda item: item["net"]) if series else None

    largest_outflow = (
        db.query(CashTransaction)
        .filter(
            CashTransaction.is_voided == 0,
            CashTransaction.direction == "out",
            CashTransaction.transaction_date >= since_dt,
            CashTransaction.transaction_date <= end_dt,
        )
        .order_by(CashTransaction.amount.desc())
        .first()
    )
    top_expense_rows = (
        db.query(CashTransaction.type, func.sum(CashTransaction.amount).label("total"))
        .filter(
            CashTransaction.is_voided == 0,
            CashTransaction.direction == "out",
            CashTransaction.transaction_date >= since_dt,
            CashTransaction.transaction_date <= end_dt,
        )
        .group_by(CashTransaction.type)
        .order_by(func.sum(CashTransaction.amount).desc())
        .limit(3)
        .all()
    )

    return {
        "days": days,
        "total_in": total_in,
        "total_out": total_out,
        "net": net,
        "moves_in": moves_in,
        "moves_out": moves_out,
        "active_days": len(series),
        "avg_daily_net": (net / days).quantize(Decimal("0.01")) if days else Decimal("0"),
        "best_day": best_day,
        "worst_day": worst_day,
        "largest_outflow": (
            {
                "id": int(largest_outflow.id),
                "amount": Decimal(str(largest_outflow.amount or 0)),
                "type": largest_outflow.type,
                "notes": largest_outflow.notes,
                "created_at": largest_outflow.created_at.isoformat()
                if largest_outflow.created_at
                else None,
            }
            if largest_outflow is not None
            else None
        ),
        "top_expense_types": [
            {"type": row.type, "value": Decimal(str(row.total or 0)).quantize(Decimal("0.01"))}
            for row in top_expense_rows
        ],
        "series": series,
    }


@router.get("/insights")
def cashbox_insights(
    days: int = Query(30, ge=1, le=365),
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.require_cashier_manager_owner),
):
    return _build_insights(db, days)


@router.get("/overview")
def cashbox_overview(
    period: Optional[str] = Query(None, description="day/week/month/year/all"),
    from_date: Optional[str] = Query(None),
    to_date: Optional[str] = Query(None),
    insights_days: int = Query(30, ge=1, le=365),
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.require_cashier_manager_owner)
):
    """Phase 1: the cashbox header in ONE call.

    Previously the screen fired /summary (via /stats), /stats and
    /insights separately — and /stats internally re-ran the summary —
    so one paint cost 3+ round trips over the same aggregates. The
    shape is exactly /stats plus an `insights` key; /stats and
    /insights stay for other consumers.
    """
    stats = _build_stats(db, period, from_date, to_date)
    return {**stats, "insights": _build_insights(db, insights_days)}


@router.get("/months")
def cashbox_months(
    months: int | None = Query(None, ge=1),
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.require_cashier_manager_owner),
):
    """Month ledger with automatic archive boundaries from actual salon data."""
    return cashbox_monthly_service.list_months(db, months=months)


@router.get("/months/{year}/{month}")
def cashbox_month_report(
    year: int,
    month: int,
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.require_cashier_manager_owner),
):
    """Live totals and breakdowns for one month, plus its approved snapshot."""
    try:
        return cashbox_monthly_service.build_month_report(db, year, month)
    except CashboxMonthError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post(
    "/months/{year}/{month}/approve",
    dependencies=[Depends(rate_limit("cashbox_month_approve", max_requests=10, window_seconds=60))],
)
def approve_cashbox_month(
    year: int,
    month: int,
    payload: CashboxMonthApproveRequest | None = None,
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.require_cashbox_approver),
):
    """Freeze a finished month's statement. Approved months are immutable."""
    try:
        return cashbox_monthly_service.approve_month(
            db,
            year,
            month,
            user=current_user,
            notes=payload.notes if payload else None,
        )
    except CashboxMonthAlreadyApproved as exc:
        raise HTTPException(status_code=409, detail=str(exc))
    except CashboxMonthNotClosed as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except CashboxMonthError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


def _enrich_tx(tx: CashTransaction) -> CashTransaction:
    # إثراء مؤقت للعرض: انسخ recipient من notes إن وجد prefix
    try:
        if not getattr(tx, "recipient_name", None) and tx.notes and "المستفيد:" in tx.notes:
            tx.recipient_name = tx.notes.split("المستفيد:")[1].strip().split("\n")[0].strip()[:100]
    except Exception:
        pass
    return tx


@router.get("/transactions/{transaction_id}", response_model=CashTransactionOut)
def get_cash_transaction(
    transaction_id: int,
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.require_cashier_manager_owner),
):
    from sqlalchemy.orm import joinedload
    tx = db.query(CashTransaction).options(joinedload(CashTransaction.created_by_user), joinedload(CashTransaction.user)).filter(CashTransaction.id == transaction_id).first()
    if not tx:
        raise HTTPException(status_code=404, detail="الحركة غير موجودة")
    return _enrich_tx(tx)


@router.get("/transactions", response_model=list[CashTransactionOut])
def cashbox_transactions(
    response: Response = None,
    from_date: Optional[str] = Query(None),
    to_date: Optional[str] = Query(None),
    q: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    direction: Optional[str] = Query(None),
    type: Optional[str] = Query(None),
    payment_method: Optional[str] = Query(None),
    is_voided: Optional[bool] = Query(None),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    page: Optional[int] = Query(None, ge=1),
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.require_cashier_manager_owner)
):
    from sqlalchemy import or_
    from sqlalchemy.orm import joinedload
    query = db.query(CashTransaction).options(joinedload(CashTransaction.created_by_user), joinedload(CashTransaction.user))

    # Date range: interpret YYYY-MM-DD as salon-local day bounds (UTC) to avoid midnight drift.
    # Phase 0: an unparseable date is a 400, never a silently dropped
    # filter — the caller must not be shown another period's numbers
    # under the period they asked for.
    if from_date:
        try:
            start_day = datetime.strptime(from_date, "%Y-%m-%d").date()
            start_dt, _ = salon_day_bounds_utc(start_day)
        except ValueError:
            try:
                start_dt = datetime.fromisoformat(from_date)
            except Exception:
                raise HTTPException(
                    status_code=400,
                    detail="صيغة تاريخ البداية غير صالحة — استخدم YYYY-MM-DD",
                )
        query = query.filter(CashTransaction.transaction_date >= start_dt)
    if to_date:
        try:
            end_day = datetime.strptime(to_date, "%Y-%m-%d").date()
            _, end_dt = salon_day_bounds_utc(end_day)
        except ValueError:
            try:
                end_dt = datetime.fromisoformat(to_date)
            except Exception:
                raise HTTPException(
                    status_code=400,
                    detail="صيغة تاريخ النهاية غير صالحة — استخدم YYYY-MM-DD",
                )
        query = query.filter(CashTransaction.transaction_date <= end_dt)

    # Search
    term = q or search
    if term:
        like = f"%{term}%"
        query = query.filter(
            or_(
                CashTransaction.transaction_no.ilike(like),
                CashTransaction.reference_no.ilike(like),
                CashTransaction.type.ilike(like),
                CashTransaction.notes.ilike(like),
                CashTransaction.payment_method.ilike(like),
            )
        )

    if direction and direction != "all":
        query = query.filter(CashTransaction.direction == direction)

    if type and type != "all":
        query = query.filter(CashTransaction.type == type)

    if payment_method and payment_method != "all":
        if payment_method == "non_cash":
            query = query.filter(CashTransaction.payment_method != "cash")
        elif payment_method == "cash":
            query = query.filter(CashTransaction.payment_method == "cash")
        else:
            query = query.filter(CashTransaction.payment_method == payment_method)

    if is_voided is not None:
        # DB stores boolean/int (True/1) — accept both
        if is_voided:
            query = query.filter(or_(CashTransaction.is_voided == True, CashTransaction.is_voided == 1))  # noqa: E712
        else:
            query = query.filter(or_(CashTransaction.is_voided == False, CashTransaction.is_voided == 0))  # noqa: E712

    query = query.order_by(CashTransaction.transaction_date.desc(), CashTransaction.id.desc())

    # Pagination: page overrides offset
    if page is not None:
        offset = (page - 1) * limit

    total = query.count()
    if response is not None:
        # The screen's "N movements / M pages" line needs the unfiltered
        # total; without this it guesses (items < pageSize → sets total = items).
        response.headers["X-Total-Count"] = str(total)
        response.headers["X-Page"] = str(((offset) // limit) + 1)
        response.headers["X-Page-Size"] = str(limit)

    rows = query.offset(offset).limit(limit).all()
    return [_enrich_tx(r) for r in rows]


@router.get("/transactions/{transaction_id}/pdf")
def get_transaction_receipt_pdf(
    transaction_id: int,
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.require_cashier_manager_owner)
):
    transaction = db.query(CashTransaction).filter(CashTransaction.id == transaction_id).first()
    if not transaction:
        raise HTTPException(status_code=404, detail="الحركة غير موجودة")
    
    settings = db.query(BusinessSettings).first()
    
    pdf_path = generate_cash_receipt_pdf(
        transaction,
        settings=settings
    )
    
    return FileResponse(
        pdf_path,
        media_type="application/pdf",
        filename=f"receipt_TX_{transaction_id}.pdf"
    )


@router.post(
    "/transactions",
    response_model=CashTransactionOut,
    dependencies=[Depends(rate_limit("cashbox_create_transaction", max_requests=30, window_seconds=60))],
)
def create_manual_cash_transaction(
    payload: CashTransactionCreate,
    request: Request = None,
    db: Session = Depends(deps.get_db),
    # Till operators record the cash they physically handle (same width as
    # pos-shift open/close); owner_or_manager here locked the cashier's own
    # cashbox page out of its primary write with 403. Accountant stays
    # read/audit only, matching require_shift_operator elsewhere.
    current_user: User = Depends(deps.require_shift_operator)
):
    # Phase 0: a manual movement lands in the current salon month; a
    # closed month is frozen for expenses/invoices and must be frozen
    # for hand-written cash movements too (the hole this closes).
    ensure_month_open(db, salon_now().date(), "تسجيل حركات خزنة يدوية فيه")
    try:
        transaction_type = "manual_deposit" if payload.direction == "in" else "manual_withdraw"
        # تفاصيل أكثر عند الإنشاء: المستفيد + المرجع يُضاف للملاحظات مع الحفاظ على التوافق
        enriched_notes = payload.notes or ""
        if payload.recipient_name:
            enriched_notes = f"{enriched_notes}\nالمستفيد: {payload.recipient_name}".strip()
        if payload.reference_no:
            enriched_notes = f"{enriched_notes}\nالمرجع: {payload.reference_no}".strip()

        # Phase 0: movement + audit commit together (previously the
        # movement committed inside the CRUD, then the audit wrote after
        # — a failed audit still left booked money with no trail).
        row = create_cash_transaction(
            db,
            direction=payload.direction,
            amount=payload.amount,
            transaction_type=transaction_type,
            payment_method=payload.payment_method or "cash",
            notes=enriched_notes or payload.notes,
            user_id=current_user.id,
            reference_no=payload.reference_no,
            commit=False,
            idempotency_key=payload.idempotency_key,
            recipient_name=payload.recipient_name,
        )
        if getattr(row, "_idempotent_replay", False):
            # Retried submit: the original movement is the answer; a
            # second audit row for money that did not move would lie.
            return row
        # تأكد أن المنشئ يظهر في الرد مباشرة (عالمي متوسط)
        try:
            row.created_by_user_id = current_user.id
            row.created_by_user = current_user  # type: ignore
            row.user = current_user  # type: ignore
        except Exception:
            pass

        create_audit_log(
            db,
            action="CASH_TRANSACTION_CREATED",
            entity_name="cash_transactions",
            entity_id=row.id,
            user_id=current_user.id,
            user_name=getattr(current_user, "full_name", None) or getattr(current_user, "username", None),
            ip_address=request.client.host if request and request.client else None,
            user_agent=(request.headers.get("user-agent")[:255] if request else None),
            new_values={
                "id": row.id,
                "direction": row.direction,
                "amount": str(row.amount),
                "type": row.type,
                "idempotency_key": payload.idempotency_key,
            },
            commit=False,
        )
        db.commit()
        db.refresh(row)

        return row

    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


class CashTransactionVoidRequest(BaseModel):
    reason: str = Field(min_length=3, max_length=500)


@router.post(
    "/transactions/{transaction_id}/void",
    response_model=CashTransactionOut,
    dependencies=[Depends(rate_limit("cashbox_void_transaction", max_requests=30, window_seconds=60))],
)
def void_manual_cash_transaction(
    transaction_id: int,
    payload: CashTransactionVoidRequest,
    request: Request = None,
    db: Session = Depends(deps.get_db),
    # Voiding hand-written movements rewrites today's box numbers:
    # owner/manager only (the cashier who booked it cannot erase it).
    current_user: User = Depends(deps.require_cashbox_approver),
):
    """Void a manual deposit/withdraw with a mandatory reason.

    Only hand-written movements qualify — a movement linked to an
    invoice, expense, payroll or shift settlement must be corrected at
    its source (the source owns its void/reversal path), never here.
    Phase 0: previously there was no API path at all to fix a mistyped
    manual movement.
    """
    query = db.query(CashTransaction).filter(CashTransaction.id == transaction_id)
    if supports_row_lock(db):
        query = query.with_for_update()
    tx = query.first()
    if not tx:
        raise HTTPException(status_code=404, detail="الحركة غير موجودة")
    if tx.is_voided:
        raise HTTPException(status_code=409, detail="الحركة ملغاة من قبل")
    if tx.type not in {"manual_deposit", "manual_withdraw"} or tx.reference_type:
        raise HTTPException(
            status_code=400,
            detail="هذه الحركة مرتبطة بمستند آخر (فاتورة/مصروف/وردية) — صحّحها من مصدرها",
        )

    # The void changes the closed month's figures if the movement sits
    # in one: refuse, and let the owner reopen-with-reason instead.
    tx_day = None
    if tx.transaction_date is not None:
        tx_day = utc_to_salon_naive(tx.transaction_date).date()
    ensure_month_open(db, tx_day, "إلغاء حركات الخزنة فيه")

    from app.core.clock import utc_now_naive

    tx.is_voided = True
    tx.void_reason = payload.reason.strip()
    tx.voided_at = utc_now_naive()
    tx.voided_by = current_user.id
    db.add(tx)
    db.flush()
    # Cached vault balance drops the movement in the same transaction;
    # every ledger SUM already excludes voided rows, so both numbers
    # stay the same money.
    reverse_cashbox_delta(db, tx)

    create_audit_log(
        db,
        action="CASH_TRANSACTION_VOIDED",
        entity_name="cash_transactions",
        entity_id=tx.id,
        user_id=current_user.id,
        user_name=getattr(current_user, "full_name", None) or getattr(current_user, "username", None),
        ip_address=request.client.host if request and request.client else None,
        user_agent=(request.headers.get("user-agent")[:255] if request else None),
        new_values={
            "id": tx.id,
            "direction": tx.direction,
            "amount": str(tx.amount),
            "type": tx.type,
            "void_reason": tx.void_reason,
        },
        commit=False,
    )
    db.commit()
    db.refresh(tx)
    return tx




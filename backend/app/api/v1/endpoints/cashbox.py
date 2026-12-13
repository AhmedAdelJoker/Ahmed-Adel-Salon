from datetime import datetime, timedelta
from decimal import Decimal
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from sqlalchemy import case, or_, func
from app.api import deps
from app.schemas.cashbox import (
    CashboxBalanceOut,
    CashboxInsightsOut,
    CashboxMonthApproveRequest,
    CashboxMonthReportOut,
    CashboxMonthsOut,
    CashboxOverviewOut,
    CashboxRebuildOut,
    CashboxReconciliationOut,
    CashboxStatsOut,
    CashTransactionListOut,
)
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
from app.services.cashbox_stats_service import build_insights, build_stats
from app.services.cashbox_monthly_service import (
    CashboxMonthAlreadyApproved,
    CashboxMonthError,
    CashboxMonthNotClosed,
)
from app.models.cash_transaction import CashTransaction
from app.models.business_settings import BusinessSettings
from app.models.user import User
from app.services.pdf_service import generate_cash_receipt_pdf
from app.core.clock import salon_day_bounds_utc, salon_now, utc_to_salon_naive
from app.core.rate_limit import rate_limit

router = APIRouter(prefix="/cashbox", tags=["cashbox"])


@router.get("/balance", response_model=CashboxBalanceOut)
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



@router.get("/stats", response_model=CashboxStatsOut)
def cashbox_stats(
    period: Optional[str] = Query(None, description="day/week/month/year/all"),
    from_date: Optional[str] = Query(None),
    to_date: Optional[str] = Query(None),
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.require_cashier_manager_owner)
):
    return build_stats(db, period, from_date, to_date)



@router.get("/insights", response_model=CashboxInsightsOut)
def cashbox_insights(
    days: int = Query(30, ge=1, le=365),
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.require_cashier_manager_owner),
):
    return build_insights(db, days)


@router.get("/overview", response_model=CashboxOverviewOut)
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
    stats = build_stats(db, period, from_date, to_date)
    return {**stats, "insights": build_insights(db, insights_days)}


@router.get("/reconciliation", response_model=CashboxReconciliationOut)
def cashbox_reconciliation(
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.require_cashbox_approver),
):
    """Integrity check: cached vault balances + daily aggregates vs ledger.

    Approver-only (owner/manager): the same population that can void and
    approve months is the one that should see — and fix — drift.
    """
    from app.services.cashbox_reconciliation_service import reconcile_cashbox

    return reconcile_cashbox(db)


@router.post("/reconciliation/rebuild", response_model=CashboxRebuildOut)
def cashbox_rebuild_aggregates(
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.require_cashbox_approver),
):
    """Recompute daily aggregates wholesale from the ledger, then re-check."""
    from app.services.cashbox_reconciliation_service import (
        rebuild_daily_aggregates,
        reconcile_cashbox,
    )

    rebuilt = rebuild_daily_aggregates(db)
    create_audit_log(
        db,
        action="CASHBOX_AGGREGATES_REBUILT",
        entity_name="cashbox_daily_aggregates",
        entity_id=None,
        user_id=current_user.id,
        user_name=getattr(current_user, "full_name", None) or getattr(current_user, "username", None),
        new_values=rebuilt,
        commit=False,
    )
    db.commit()
    return {**rebuilt, "reconciliation": reconcile_cashbox(db)}


@router.get("/months", response_model=CashboxMonthsOut)
def cashbox_months(
    months: int | None = Query(None, ge=1),
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.require_cashier_manager_owner),
):
    """Month ledger with automatic archive boundaries from actual salon data."""
    return cashbox_monthly_service.list_months(db, months=months)


@router.get("/months/{year}/{month}", response_model=CashboxMonthReportOut)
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
    response_model=CashboxMonthReportOut,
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


def _transactions_query(
    db: Session,
    *,
    from_date: str | None = None,
    to_date: str | None = None,
    q: str | None = None,
    search: str | None = None,
    direction: str | None = None,
    type: str | None = None,
    payment_method: str | None = None,
    is_voided: bool | None = None,
):
    """The filtered ledger query shared by the list and the CSV export.

    Date range is interpreted as salon-local day bounds (UTC) to avoid
    midnight drift; an unparseable date is a 400, never a silently
    dropped filter (Phase 0).
    """
    from sqlalchemy.orm import joinedload

    query = db.query(CashTransaction).options(
        joinedload(CashTransaction.created_by_user),
        joinedload(CashTransaction.user),
        joinedload(CashTransaction.voided_by_user),
    )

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

    term = q or search
    if term:
        like = f"%{term}%"
        query = query.filter(
            or_(
                CashTransaction.transaction_no.ilike(like),
                CashTransaction.reference_no.ilike(like),
                CashTransaction.recipient_name.ilike(like),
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
        if is_voided:
            query = query.filter(or_(CashTransaction.is_voided == True, CashTransaction.is_voided == 1))  # noqa: E712
        else:
            query = query.filter(or_(CashTransaction.is_voided == False, CashTransaction.is_voided == 0))  # noqa: E712

    return query.order_by(CashTransaction.transaction_date.desc(), CashTransaction.id.desc())


@router.get("/transactions/export")
def cashbox_transactions_export(
    locale: str = Query("ar"),
    currency: str = Query(""),
    from_date: Optional[str] = Query(None),
    to_date: Optional[str] = Query(None),
    q: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    direction: Optional[str] = Query(None),
    type: Optional[str] = Query(None),
    payment_method: Optional[str] = Query(None),
    is_voided: Optional[bool] = Query(None),
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.require_cashier_manager_owner),
):
    """Full filtered ledger as a streamed CSV (Phase 3).

    Replaces the browser-side 500-row partial export: same filters as the
    ledger, streamed row by row, with the row count in X-Export-Count.
    Defined before /transactions/{id} so "export" is never parsed as an id.
    """
    from app.services.cashbox_export_service import iter_cashbox_csv

    query = _transactions_query(
        db,
        from_date=from_date,
        to_date=to_date,
        q=q,
        search=search,
        direction=direction,
        type=type,
        payment_method=payment_method,
        is_voided=is_voided,
    )
    total = query.count()
    return StreamingResponse(
        iter_cashbox_csv(query, locale=locale, currency=currency),
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": "attachment; filename=cashbox-export.csv",
            "X-Export-Count": str(total),
        },
    )


@router.get("/transactions/export.xlsx")
def cashbox_transactions_export_excel(
    locale: str = Query("ar"),
    currency: str = Query(""),
    from_date: Optional[str] = Query(None),
    to_date: Optional[str] = Query(None),
    q: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    direction: Optional[str] = Query(None),
    type: Optional[str] = Query(None),
    payment_method: Optional[str] = Query(None),
    is_voided: Optional[bool] = Query(None),
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.require_cashier_manager_owner),
):
    """Same filtered ledger as an .xlsx workbook (Phase 3, item 4)."""
    from io import BytesIO

    from app.services.cashbox_export_service import build_cashbox_excel

    query = _transactions_query(
        db,
        from_date=from_date,
        to_date=to_date,
        q=q,
        search=search,
        direction=direction,
        type=type,
        payment_method=payment_method,
        is_voided=is_voided,
    )
    total = query.count()
    payload = BytesIO(build_cashbox_excel(query, locale=locale, currency=currency))
    return StreamingResponse(
        payload,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": "attachment; filename=cashbox-export.xlsx",
            "X-Export-Count": str(total),
        },
    )


@router.get("/transactions/{transaction_id}", response_model=CashTransactionOut)
def get_cash_transaction(
    transaction_id: int,
    db: Session = Depends(deps.get_db),
    current_user: User = Depends(deps.require_cashier_manager_owner),
):
    from sqlalchemy.orm import joinedload
    tx = db.query(CashTransaction).options(joinedload(CashTransaction.created_by_user), joinedload(CashTransaction.user), joinedload(CashTransaction.voided_by_user)).filter(CashTransaction.id == transaction_id).first()
    if not tx:
        raise HTTPException(status_code=404, detail="الحركة غير موجودة")
    return tx


@router.get("/transactions", response_model=CashTransactionListOut)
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
    query = _transactions_query(
        db,
        from_date=from_date,
        to_date=to_date,
        q=q,
        search=search,
        direction=direction,
        type=type,
        payment_method=payment_method,
        is_voided=is_voided,
    )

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
    current_page = (offset // limit) + 1 if limit else 1
    return {
        "items": rows,
        "total": total,
        "page": current_page,
        "page_size": limit,
        "total_pages": max(1, -(-total // limit)) if limit else 1,
    }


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
        # Phase 3: recipient/reference are first-class columns. They used to
        # be string-injected into notes ("المستفيد: …") and scraped back out
        # for display — unfilterable and locale-fragile. Migration
        # e7c9a1b4d2f6 backfills the legacy rows; notes now carry only the
        # operator's free text.
        # Phase 0: movement + audit commit together (previously the
        # movement committed inside the CRUD, then the audit wrote after
        # — a failed audit still left booked money with no trail).
        row = create_cash_transaction(
            db,
            direction=payload.direction,
            amount=payload.amount,
            transaction_type=transaction_type,
            payment_method=payload.payment_method or "cash",
            notes=payload.notes,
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
    from app.services.cashbox_reconciliation_service import record_movement_aggregate

    record_movement_aggregate(db, tx, sign=-1)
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




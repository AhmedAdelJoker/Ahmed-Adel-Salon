from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

import logging

from datetime import datetime, timedelta
from decimal import Decimal
from typing import List, Optional

from app.db.session import get_db
from app.core.config import settings
from app.api.deps import (
    require_cashier_manager_owner,
    require_owner_or_manager,
    require_shift_operator,
)
from app.models.user import User
from app.models.pos_shift import PosShift
from app.models.invoice import Invoice
from app.models.invoice_adjustment_request import InvoiceAdjustmentRequest
from app.models.discount_approval_request import DiscountApprovalRequest
from app.models.expense import Expense
from app.models.cash_transaction import CashTransaction
from app.models.business_settings import BusinessSettings
from app.schemas.pos_shift import (
    CashSettlementRead,
    CashSettlementShiftRead,
    CashSettlementSummary,
    DailySummaryResponse,
    DailySummaryShiftRead,
    DailySummaryTotals,
    DailySummaryUserRead,
    PosShiftClose,
    PosShiftOpen,
    SettleShiftPayload,
    SettleShiftResult,
)
from app.services.pos_shift_service import (
    auto_close_expired_shifts,
    is_within_working_hours,
    next_closing_moment,
    shift_window_totals,
)
from app.services.activity_log_service import log_activity
from app.services.financial_policy import get_financial_policy
from app.core.clock import (
    coerce_naive,
    DEFAULT_TIMEZONE,
    salon_day_bounds_utc,
    salon_now,
    salon_timezone,
    utc_now_naive,
)
from app.core.security import verify_password

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/pos-shifts", tags=["POS Shifts"])

@router.post("/auto-close-expired")
def auto_close_expired_shifts_endpoint(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_manager)
):
    """Trigger global auto-close check for all shifts."""
    count = auto_close_expired_shifts(db)
    return {"status": "ok", "closed_shifts": count}

@router.get("/current")
def get_current_shift(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_shift_operator)
):
    # Proactively check and close all expired shifts
    auto_close_expired_shifts(db)

    shift = db.query(PosShift).options(joinedload(PosShift.user)).filter(
        PosShift.user_id == current_user.id,
        PosShift.status == "open"
    ).first()
    return shift

@router.get("/current/stats")
def get_current_shift_stats(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_shift_operator),
):
    """Live, money-grade figures for the operator's open shift.

    Mirrors the exact aggregation used by `close_shift` (1s lower-bound
    tolerance, drafts excluded, same expense status filter) so the "expected
    cash" the cashier sees while closing matches the figure the server stamps
    one second later. `ShiftSidebar` used to derive this client-side from
    `total_sales` (which includes card + split) and never subtracted expenses,
    so the العجز/الزيادة indicator was wrong whenever card sales existed.
    """
    auto_close_expired_shifts(db)

    shift = (
        db.query(PosShift)
        .filter(PosShift.user_id == current_user.id, PosShift.status == "open")
        .first()
    )
    if shift is None:
        return {"shift_id": None, "stats": None}

    # Two clocks, one question each: the invoice window is compared against
    # UTC-stamped created_at, so its "now" is UTC. The closing countdown asks
    # when the salon's wall clock reaches closing time, so its "now" is the
    # salon's. Sharing one value between both moved the window by the UTC
    # offset and mislabelled live sales.
    opened_at = coerce_naive(shift.opened_at)
    now_utc = utc_now_naive()
    now_salon = salon_now()

    totals = shift_window_totals(
        db,
        user_id=shift.user_id,
        start=opened_at,
        end=now_utc,
        opening_cash=shift.opening_cash,
    )

    rules = get_financial_policy(db)
    try:
        warning_minutes = max(
            0.0, float(rules.get("shiftCloseWarningMinutes", 15) or 0)
        )
    except (TypeError, ValueError):
        warning_minutes = 15.0

    # The variance the close will be refused for, sent to the client so the
    # cashier can be asked for the note and the manager's co-signature in the
    # same dialog, instead of discovering the gate after a rejected attempt.
    try:
        discrepancy_limit = max(
            0.0, float(rules.get("maxCashDiscrepancyWithoutNote", 0) or 0)
        )
    except (TypeError, ValueError):
        discrepancy_limit = 0.0

    next_close = next_closing_moment(db)
    closing_in_minutes = None
    if next_close is not None:
        closing_in_minutes = max(0.0, (next_close - now_salon).total_seconds() / 60.0)

    return {
        "shift_id": shift.id,
        "opened_at": shift.opened_at,
        "stats": {
            "total_sales": float(totals["total_sales"]),
            "cash_sales": float(totals["cash_sales"]),
            "card_sales": float(totals["card_sales"]),
            "split_sales": float(totals["split_sales"]),
            "discount_total": float(totals["discount_total"]),
            "invoice_count": totals["invoice_count"],
            "service_count": totals["service_count"],
            "product_count": totals["product_count"],
            "total_expenses": float(totals["total_expenses"]),
            "cash_expenses": float(totals["cash_expenses"]),
            "expected_closing_cash": float(totals["expected_closing_cash"]),
            "closing_in_minutes": closing_in_minutes,
            "warning_minutes": warning_minutes,
            "discrepancy_limit": discrepancy_limit,
        },
    }


SHIFT_OVERRIDE_ROLES = ("owner", "admin", "manager", "accountant")


@router.post("/open")
def open_shift(
    payload: PosShiftOpen,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_shift_operator)
):
    # Typed body: a negative opening float, a string, or a missing amount now
    # arrives as a 422 naming the field, instead of a 500 from `Decimal()` or a
    # negative drawer balance that no report could explain.
    within_hours = is_within_working_hours(db)
    override = bool(payload.override_hours)
    override_reason = str(payload.override_reason or "").strip()

    if not within_hours:
        if not override:
            raise HTTPException(
                status_code=400,
                detail="لا يمكن فتح الوردية خارج ساعات عمل المحل الرسمية",
            )
        if str(current_user.role or "").lower() not in SHIFT_OVERRIDE_ROLES:
            raise HTTPException(
                status_code=403,
                detail="فتح الوردية خارج الدوام متاح للمدير والمالك فقط",
            )
        if not override_reason:
            raise HTTPException(
                status_code=400,
                detail="اذكر سبب فتح الوردية خارج ساعات العمل",
            )

    # Req B4 (salon-wide): at most ONE open shift in the ENTIRE salon. A new
    # shift can't be opened while ANY employee has one open; it must close
    # first. (Per-user check subsumed.)
    existing = db.query(PosShift).filter(PosShift.status == "open").first()
    if existing:
        raise HTTPException(status_code=400, detail="يوجد وردية مفتوحة في المحل بالفعل")

    opening_note = payload.opening_note
    if not within_hours and override:
        opening_note = (
            f"{opening_note or ''} | تجاوز خارج الدوام: {override_reason}"
        ).strip(" |")

    shift = PosShift(
        user_id=current_user.id,
        opening_cash=payload.opening_cash,
        opening_note=opening_note,
        status="open"
    )
    db.add(shift)
    try:
        db.flush()
    except IntegrityError:
        # Req B4: partial unique index `ix_pos_shifts_one_open_per_user`
        # caught a concurrent double-open (the app-level check is TOCTOU).
        db.rollback()
        raise HTTPException(status_code=400, detail="يوجد وردية مفتوحة في المحل بالفعل")

    from app.crud.core_business import (
        create_cash_transaction,
        find_existing_cash_transaction,
        generate_cash_transaction_no,
    )
    oc = float(shift.opening_cash or 0)
    if oc > 0:
        create_cash_transaction(
            db,
            direction="in",
            amount=oc,
            transaction_type="opening_balance",
            payment_method="cash",
            notes=f"رصيد افتتاحي وردية #{shift.id} - {current_user.full_name or current_user.username}",
            user_id=current_user.id,
            reference_type="pos_shift",
            reference_id=shift.id,
            reference_no=f"SHIFT-{shift.id}",
            commit=False,
        )

    if not within_hours and override:
        log_activity(
            db,
            user_id=current_user.id,
            action="OPEN_SHIFT_OUTSIDE_HOURS",
            entity_type="PosShift",
            entity_id=str(shift.id),
            description=(
                f"فتح وردية خارج ساعات العمل بواسطة "
                f"{current_user.full_name or current_user.username} — السبب: {override_reason}"
            ),
            commit=False,
        )

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=400, detail="يوجد وردية مفتوحة في المحل بالفعل")
    db.refresh(shift)
    return shift

@router.post("/{shift_id}/close")
def close_shift(
    shift_id: int,
    payload: PosShiftClose,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_shift_operator)
):
    # Serialise concurrent closes on engines with row locks; without this two
    # requests could both compute totals and stamp the same open shift closed.
    from app.core.locking import lock_one

    shift = lock_one(db, PosShift, shift_id)
    if not shift:
        raise HTTPException(status_code=404, detail="الوردية غير موجودة")
    if current_user.role == "cashier" and shift.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="يمكنك إغلاق ورديتك فقط")

    if shift.status == "closed":
        raise HTTPException(status_code=400, detail="الوردية مغلقة بالفعل")

    # Aggregate Data
    # The window carries a 1s tolerance at both ends. SQLite stores server-side
    # CURRENT_TIMESTAMP without microseconds while bound datetimes carry
    # ".000000", so same-second invoices would string-compare as older
    # than opened_at and silently drop out of the close aggregates.
    # The upper bound matters just as much: without it an invoice raised while
    # this request was in flight gets folded into a shift that closed before it
    # existed, and the day's cash no longer reconciles.
    #
    # The arithmetic itself lives in `shift_window_totals`, shared with the
    # live tiles, the archived reprint and the auto-closer, so the figure the
    # cashier counted against is the figure the server stamps.
    # `closing_at` is stamped into `closed_at`, a UTC column sitting next to the
    # UTC `opened_at` written by SQLite's CURRENT_TIMESTAMP. It used to carry
    # the salon clock, so a closed shift's window sat three hours ahead of the
    # UTC invoices it was meant to contain and its reprint could pull in sales
    # raised long after the close.
    closing_at = utc_now_naive()
    opened_at = coerce_naive(shift.opened_at) or closing_at
    totals = shift_window_totals(
        db,
        user_id=shift.user_id,
        start=opened_at,
        end=closing_at,
        opening_cash=shift.opening_cash,
        shift_id=shift.id,
    )
    total_sales = totals["total_sales"]
    cash_sales = totals["cash_sales"]
    discount_total = totals["discount_total"]
    invoice_count = totals["invoice_count"]
    service_count = totals["service_count"]
    product_count = totals["product_count"]

    actual_closing_cash = payload.counted_cash
    expected_closing_cash = totals["expected_closing_cash"]

    # Owner-configured cash discrepancy policy (financial_rules.maxCashDiscrepancyWithoutNote):
    # beyond this variance the close must carry an explanatory note, and a
    # cashier needs a manager to co-sign it. 0 keeps the pre-gate behaviour.
    managed_roles = {"manager", "owner", "admin"}
    discrepancy_limit = Decimal(
        str(
            get_financial_policy(db).get("maxCashDiscrepancyWithoutNote", 0)
            or 0
        )
    )
    variance = actual_closing_cash - expected_closing_cash
    if discrepancy_limit > 0 and abs(variance) > discrepancy_limit:
        closing_note = str(payload.closing_note or "").strip()
        if not closing_note:
            raise HTTPException(
                status_code=400,
                detail="العجز/الزيادة تجاوزت الحد المسموح — اذكر السبب في ملاحظة الإغلاق",
            )
        if str(current_user.role or "").lower() not in managed_roles:
            approver_username = str(payload.approver_username or "").strip()
            approver_password = str(payload.approver_password or "")
            approver = (
                db.query(User).filter(User.username == approver_username).first()
                if approver_username
                else None
            )
            approved = (
                approver is not None
                and str(approver.role or "").lower() in managed_roles
                and bool(approver_password)
                and verify_password(approver_password, approver.hashed_password)
            )
            if not approved:
                raise HTTPException(
                    status_code=403,
                    detail="إغلاق بفارق تجاوز الحد المسموح يتطلب اعتماد مدير بصلاحياته",
                )
            log_activity(
                db,
                user_id=current_user.id,
                action="START_POS_SHIFT_CLOSE_DISCREPANCY",
                entity_type="PosShift",
                entity_id=str(shift_id),
                description=(
                    "إغلاق وردية بفارق تجاوز الحد، تم اعتماده بواسطة "
                    f"{approver.username} (فارق {variance})"
                ),
                commit=False,
            )

    # Close atomically. Two cashiers on two terminals can both read
    # status == "open" and both compute totals; a conditional UPDATE means the
    # database picks one winner and the loser is told, instead of the second
    # write overwriting the first one's figures.
    claimed = (
        db.query(PosShift)
        .filter(PosShift.id == shift_id, PosShift.status == "open")
        .update(
            {
                PosShift.status: "closed",
                PosShift.closed_at: closing_at,
                PosShift.actual_closing_cash: actual_closing_cash,
                PosShift.expected_closing_cash: expected_closing_cash,
                PosShift.total_sales: total_sales,
                PosShift.invoice_count: invoice_count,
                PosShift.discount_total: discount_total,
                PosShift.closing_note: payload.closing_note,
            },
            synchronize_session=False,
        )
    )
    if not claimed:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="تم إغلاق الوردية من جهاز آخر — حدّث الصفحة قبل الإغلاق مرة أخرى",
        )

    db.commit()
    db.refresh(shift)

    # Req B3: an employee closing their own shift triggers the auto-close
    # machinery. The just-closed shift is no longer `open`, so this only ever
    # affects anything still open (e.g. shop-close + grace reached). Best
    # effort; never blocks the manual close response.
    try:
        auto_close_expired_shifts(db)
    except Exception:
        logger.exception("auto-close after manual shift close failed")

    # Return enriched data
    return {
        "shift": shift,
        "stats": {
            "cash_sales": cash_sales,
            "card_sales": totals["card_sales"],
            "split_sales": totals["split_sales"],
            "service_count": service_count,
            "product_count": product_count,
            "total_expenses": totals["total_expenses"],
            "cashier_name": current_user.full_name or current_user.username
        }
    }

@router.get("/{shift_id}/stats")
def get_shift_stats(
    shift_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_shift_operator),
):
    """Money-grade breakdown for a (usually closed) shift — the reprint source.

    Same aggregation as `close_shift` run over the shift's stored window, so a
    reprint weeks later reconciles with the figures stamped at close time.
    """
    shift = db.query(PosShift).filter(PosShift.id == shift_id).first()
    if not shift:
        raise HTTPException(status_code=404, detail="الوردية غير موجودة")
    if current_user.role == "cashier" and shift.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="يمكنك رؤية ورديتك فقط")

    opened_at = coerce_naive(shift.opened_at)
    if opened_at is None:
        raise HTTPException(status_code=400, detail="الوردية بلا وقت افتتاح")

    closed_at = coerce_naive(shift.closed_at)
    # Stored stamps are UTC and so is the live window end they are compared
    # against; the salon clock here would shift the reprint by the UTC offset.
    end = closed_at if shift.status == "closed" and closed_at else utc_now_naive()

    totals = shift_window_totals(
        db,
        user_id=shift.user_id,
        start=opened_at,
        end=end,
        opening_cash=shift.opening_cash,
    )

    return {
        "shift_id": shift.id,
        "stats": {
            "total_sales": float(totals["total_sales"]),
            "cash_sales": float(totals["cash_sales"]),
            "card_sales": float(totals["card_sales"]),
            "split_sales": float(totals["split_sales"]),
            "discount_total": float(totals["discount_total"]),
            "invoice_count": totals["invoice_count"],
            "service_count": totals["service_count"],
            "product_count": totals["product_count"],
            "total_expenses": float(totals["total_expenses"]),
            "cash_expenses": float(totals["cash_expenses"]),
            "opening_cash": float(shift.opening_cash or 0),
            "expected_closing_cash": float(totals["expected_closing_cash"]),
            "actual_closing_cash": float(shift.actual_closing_cash or 0)
            if shift.status == "closed"
            else None,
        },
    }


@router.get("/daily-summary", response_model=DailySummaryResponse)
def get_daily_summary(
    date_str: Optional[str] = None, # YYYY-MM-DD
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_manager)
):
    if date_str:
        try:
            target_date = datetime.strptime(date_str, "%Y-%m-%d").date()
        except ValueError:
            raise HTTPException(status_code=400, detail="صيغة التاريخ غير صحيحة. استخدم YYYY-MM-DD")
    else:
        target_date = salon_now().date()
        
    # The reported day is the salon's calendar day, but every column the window
    # is compared against holds UTC. `salon_day_bounds_utc` expresses the shop's
    # [00:00, 23:59:59] in the storage clock; building it with `combine`
    # silently trimmed the first/last UTC-offset hours off the report.
    start_of_day, end_of_day = salon_day_bounds_utc(target_date)
    
    # P1-3: overlap filter instead of `opened_at`-only. A shift that opened
    # before the day and/or closes after it (e.g. spans midnight) is included
    # on EVERY day it touches, not just its opening day. A shift that hasn't
    # opened yet by `start_of_day`, or that ended before `start_of_day`, is
    # excluded. `spans_midnight` lets the UI flag it.
    shifts = db.query(PosShift).options(joinedload(PosShift.user)).filter(
        PosShift.opened_at <= end_of_day,
        or_(
            PosShift.closed_at.is_(None),
            PosShift.closed_at >= start_of_day,
        ),
    ).all()

    # The day's expenses by their BUSINESS date — a pure DATE column with no
    # time component. Comparing to the calendar day (not a UTC window) keeps a
    # midnight row on its own day in every timezone, instead of slipping it
    # into the previous day under a negative offset.
    expenses = (
        db.query(Expense)
        .options(joinedload(Expense.created_by_user))
        .filter(Expense.business_date == target_date)
        .all()
    )

    # Aggregate from SQL instead of loading every invoice row into Python:
    # same filters as the ledger so `summary.total_sales` and the shift rows
    # share one source of truth.
    inv_agg = (
        db.query(
            func.sum(Invoice.total_amount).label("total"),
            func.sum(Invoice.subtotal_amount).label("gross"),
            func.sum(Invoice.discount_amount).label("discount"),
            func.sum(Invoice.tax_amount).label("tax"),
            func.count(Invoice.id).label("count"),
        )
        .filter(
            Invoice.created_at >= start_of_day,
            Invoice.created_at <= end_of_day,
            Invoice.is_draft == False,
            # A voided invoice is money the salon never took.
            Invoice.is_closed == False,
        )
        .one()
    )
    ledger_total_sales = inv_agg.total or Decimal("0")
    invoice_count = inv_agg.count or 0
    gross_sales = inv_agg.gross or Decimal("0")
    discount_total = inv_agg.discount or Decimal("0")
    tax_total = inv_agg.tax or Decimal("0")
    net_sales = gross_sales - discount_total

    # Payment-method split of the ledger total, so cash / card / split add up
    # to the same revenue the headline shows.
    method_rows = (
        db.query(
            Invoice.payment_method,
            func.sum(Invoice.total_amount).label("amount"),
        )
        .filter(
            Invoice.created_at >= start_of_day,
            Invoice.created_at <= end_of_day,
            Invoice.is_draft == False,
            Invoice.is_closed == False,
        )
        .group_by(Invoice.payment_method)
        .all()
    )
    cash_sales = Decimal("0")
    card_sales = Decimal("0")
    split_sales = Decimal("0")
    for method, amount in method_rows:
        amount = Decimal(str(amount or 0))
        key = str(method or "cash").strip().lower()
        if key == "cash":
            cash_sales += amount
        elif key == "card":
            card_sales += amount
        else:
            split_sales += amount

    shift_items = []
    attributed_sales = Decimal("0")
    open_shift_count = 0
    for shift in shifts:
        opened = coerce_naive(shift.opened_at) or start_of_day
        if shift.status == "open":
            open_shift_count += 1
            # Live sales for open shifts, attributed via the shift/invoice link
            # (Invoice.shift_id) with a (user, window) fallback for rows that
            # predate the link. Same arithmetic the close will stamp.
            totals = shift_window_totals(
                db,
                user_id=shift.user_id,
                start=opened,
                end=end_of_day,
                shift_id=shift.id,
            )
            sales = totals["total_sales"]
            count = totals["invoice_count"]
            shift_discount = totals["discount_total"]
        else:
            sales = shift.total_sales or Decimal("0")
            count = shift.invoice_count or 0
            shift_discount = shift.discount_total or Decimal("0")
        # P1-3: a shift that crosses midnight (opens one calendar day, closes
        # another) appears on both days and is flagged.
        _opened_d = opened.date() if opened else None
        _closed = coerce_naive(shift.closed_at)
        _closed_d = _closed.date() if _closed else None
        spans_midnight = bool(_opened_d and _closed_d and _opened_d != _closed_d)

        # `sales`/`total_sales` shown for a closed shift is the full stamped
        # snapshot; `attributed_sales` must reconcile with `ledger_total_sales`
        # for THIS day. A closed shift spanning midnight splits its sales
        # between the days it touches, so re-attribute per-day from invoices.
        if shift.status != "open" and spans_midnight:
            window_start = max(opened, start_of_day) if opened else start_of_day
            window_end = min(_closed, end_of_day) if _closed else end_of_day
            per_day = shift_window_totals(
                db,
                user_id=shift.user_id,
                start=window_start,
                end=window_end,
                shift_id=shift.id,
            )
            attributed_today = per_day["total_sales"]
        else:
            attributed_today = sales
        attributed_sales += attributed_today
        # Cash difference = expected till balance minus what was actually counted.
        expected = shift.expected_closing_cash
        actual = shift.actual_closing_cash
        cash_difference = (
            (expected - actual) if (expected is not None and actual is not None) else None
        )
        shift_items.append(
            DailySummaryShiftRead(
                id=shift.id,
                status=shift.status,
                opened_at=shift.opened_at,
                closed_at=shift.closed_at,
                total_sales=sales,
                invoice_count=count,
                opening_cash=shift.opening_cash,
                expected_closing_cash=expected,
                actual_closing_cash=actual,
                cash_difference=cash_difference,
                discount_total=shift_discount,
                spans_midnight=spans_midnight,
                user=DailySummaryUserRead(
                    full_name=shift.user.full_name if shift.user else None,
                    username=shift.user.username if shift.user else None,
                ),
            )
        )
    unattributed_sales = ledger_total_sales - attributed_sales

    # Money that actually moved (approved / recorded). Pending rows are split
    # out so the cash tile and the expenses tile can never disagree.
    approved_expenses = [
        e for e in expenses if (e.status or "") in ("approved", "recorded")
    ]
    pending_expenses = [
        e for e in expenses if (e.status or "") not in ("approved", "recorded")
    ]
    cash_expenses = Decimal("0")
    non_cash_expenses = Decimal("0")
    for e in approved_expenses:
        amount = Decimal(str(e.amount or 0))
        if str(e.payment_method or "cash").lower() == "cash":
            cash_expenses += amount
        else:
            non_cash_expenses += amount
    pending_total = sum((Decimal(str(e.amount or 0)) for e in pending_expenses), Decimal("0"))

    # Day state relative to the salon calendar: a future date has no activity
    # yet; today is "open" while any shift is still open, otherwise "closed".
    today = salon_now().date()
    if target_date > today:
        day_state = "future"
    elif open_shift_count > 0:
        day_state = "open"
    else:
        day_state = "closed"

    # Refunds for the day: approved void/adjustment requests that removed an
    # invoice's money, attributed to the moment of approval (`reviewed_at`).
    # The voided invoice is already excluded from the ledger; this surfaces
    # what was taken back so "discounts + refunds" is one honest number.
    refund_rows = (
        db.query(Invoice.total_amount)
        .join(
            InvoiceAdjustmentRequest,
            InvoiceAdjustmentRequest.invoice_id == Invoice.id,
        )
        .filter(
            InvoiceAdjustmentRequest.request_type == "void",
            InvoiceAdjustmentRequest.status == "approved",
            InvoiceAdjustmentRequest.reviewed_at >= start_of_day,
            InvoiceAdjustmentRequest.reviewed_at <= end_of_day,
        )
        .all()
    )
    refunds_total = sum((Decimal(str(r[0] or 0)) for r in refund_rows), Decimal("0"))

    # Approved discount-approvals on the day. These are already reflected in
    # `invoice.discount_amount` (and hence `discount_total`); surfaced here so
    # nothing is hidden AND so they can be folded into refunds without a
    # double count. `refunds_total` = approved voids + approved discounts.
    discount_appr_rows = (
        db.query(DiscountApprovalRequest.requested_discount_amount)
        .filter(
            DiscountApprovalRequest.status == "approved",
            DiscountApprovalRequest.approved_at >= start_of_day,
            DiscountApprovalRequest.approved_at <= end_of_day,
        )
        .all()
    )
    discount_approvals_total = sum(
        (Decimal(str(r[0] or 0)) for r in discount_appr_rows), Decimal("0")
    )
    refunds_total = refunds_total + discount_approvals_total

    # P1-4: reconciliation against the cashbox ledger. Non-voided rows whose
    # `transaction_date` falls on the salon day; in vs out; net = in - out.
    cash_in_total = Decimal("0")
    cash_out_total = Decimal("0")
    for direction, amount in (
        db.query(CashTransaction.direction, func.sum(CashTransaction.amount))
        .filter(
            CashTransaction.is_voided == False,  # noqa: E712
            CashTransaction.transaction_date >= start_of_day,
            CashTransaction.transaction_date <= end_of_day,
        )
        .group_by(CashTransaction.direction)
        .all()
    ):
        if direction == "in":
            cash_in_total += Decimal(str(amount or 0))
        elif direction == "out":
            cash_out_total += Decimal(str(amount or 0))
    net_cash_flow = cash_in_total - cash_out_total

    return DailySummaryResponse(
        date=target_date,
        shifts=shift_items,
        expenses=expenses,
        summary=DailySummaryTotals(
            ledger_total_sales=ledger_total_sales,
            total_sales=ledger_total_sales,
            invoice_count=invoice_count,
            gross_sales=gross_sales,
            discount_total=discount_total,
            tax_total=tax_total,
            net_sales=net_sales,
            cash_sales=cash_sales,
            card_sales=card_sales,
            split_sales=split_sales,
            total_expenses=sum(
                (Decimal(str(e.amount or 0)) for e in approved_expenses),
                Decimal("0"),
            ),
            cash_expenses=cash_expenses,
            non_cash_expenses=non_cash_expenses,
            pending_expenses_total=pending_total,
            pending_expenses_count=len(pending_expenses),
            refunds_total=refunds_total,
            discount_approvals_total=discount_approvals_total,
            attributed_sales=attributed_sales,
            unattributed_sales=unattributed_sales,
            shift_count=len(shifts),
            open_shift_count=open_shift_count,
            timezone=str(salon_timezone()),
            currency=str(getattr(settings, "currency", None) or "ج.م"),
            generated_at=utc_now_naive(),
            day_state=day_state,
            cash_in_total=cash_in_total,
            cash_out_total=cash_out_total,
            net_cash_flow=net_cash_flow,
        ),
    )

@router.get("/daily-summary-archive", response_model=list[DailySummaryResponse])
def get_daily_summary_archive(
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    limit: int = 30,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_manager),
):
    """Archive of daily summaries for a date range, newest day first.

    Each element is exactly what `GET /daily-summary` returns for that day
    (same ledger reconciliation, same shifts + expenses + full `summary`
    breakdown), so an archive view can render a list of days and drill into
    each day's shifts without a second request shape. Reuses
    `get_daily_summary` per day so there is one source of truth.

    * `start_date`/`end_date`: inclusive `YYYY-MM-DD`. Defaults to the last
      `limit` days ending on the salon's today.
    * `limit`: hard cap on number of days returned (1..90) to bound work.
    """
    try:
        limit = max(1, min(int(limit), 90))
    except (TypeError, ValueError):
        limit = 30

    today = salon_now().date()

    if end_date:
        try:
            end = datetime.strptime(end_date, "%Y-%m-%d").date()
        except ValueError:
            raise HTTPException(status_code=400, detail="صيغة التاريخ غير صحيحة. استخدم YYYY-MM-DD")
    else:
        end = today

    if start_date:
        try:
            start = datetime.strptime(start_date, "%Y-%m-%d").date()
        except ValueError:
            raise HTTPException(status_code=400, detail="صيغة التاريخ غير صحيحة. استخدم YYYY-MM-DD")
    else:
        start = end - timedelta(days=limit - 1)

    if start > end:
        start, end = end, start

    # Bound the span so an explicit huge range can't fan out to thousands of
    # per-day queries; keep the most recent `limit` days in that case.
    if (end - start).days + 1 > limit:
        start = end - timedelta(days=limit - 1)

    results: list[DailySummaryResponse] = []
    day = end
    while day >= start:
        results.append(
            get_daily_summary(
                date_str=day.isoformat(),
                db=db,
                current_user=current_user,
            )
        )
        day -= timedelta(days=1)
    return results


@router.get("/cash-settlement", response_model=CashSettlementRead)
def get_cash_settlement(
    date_str: Optional[str] = None,  # YYYY-MM-DD
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_manager),
):
    """Drawer reconciliation for one salon day.

    For every closed shift that day: expected vs actual counted cash,
    variance, and the cash_transactions that moved money during the shift's
    window (invoice payments, expense payments, opening balance,
    settlement corrections). Non-voided rows only.
    """
    if date_str:
        try:
            target_date = datetime.strptime(date_str, "%Y-%m-%d").date()
        except ValueError:
            raise HTTPException(status_code=400, detail="صيغة التاريخ غير صحيحة. استخدم YYYY-MM-DD")
    else:
        target_date = salon_now().date()

    start_of_day, end_of_day = salon_day_bounds_utc(target_date)

    shifts = (
        db.query(PosShift)
        .options(joinedload(PosShift.user))
        .filter(
            PosShift.closed_at >= start_of_day,
            PosShift.closed_at <= end_of_day,
        )
        .order_by(PosShift.opened_at)
        .all()
    )

    shift_reads: list[CashSettlementShiftRead] = []
    total_expected = Decimal("0")
    total_actual = Decimal("0")
    total_in = Decimal("0")
    total_out = Decimal("0")
    settled_count = 0
    overage_count = 0
    shortage_count = 0

    for shift in shifts:
        opened = coerce_naive(shift.opened_at) or start_of_day
        closed = coerce_naive(shift.closed_at) or end_of_day

        movements = (
            db.query(CashTransaction)
            .filter(
                CashTransaction.is_voided == False,  # noqa: E712
                CashTransaction.transaction_date >= opened,
                CashTransaction.transaction_date <= closed,
            )
            .order_by(CashTransaction.transaction_date)
            .all()
        )

        cash_in = Decimal("0")
        cash_out = Decimal("0")
        movement_reads: list[CashSettlementMovement] = []
        for m in movements:
            amount = Decimal(str(m.amount or 0))
            if m.direction == "in":
                cash_in += amount
            elif m.direction == "out":
                cash_out += amount
            movement_reads.append(
                CashSettlementMovement(
                    direction=m.direction,
                    type=m.type,
                    amount=amount,
                    payment_method=m.payment_method,
                    reference_type=m.reference_type,
                    reference_id=m.reference_id,
                    reference_no=m.reference_no,
                    notes=m.notes,
                    transaction_date=m.transaction_date,
                )
            )

        expected = shift.expected_closing_cash or Decimal("0")
        actual = shift.actual_closing_cash
        variance = (expected - actual) if actual is not None else None

        if actual is None:
            status_word = "unsettled"
        elif variance is not None and variance > Decimal("0.01"):
            status_word = "shortage"
        elif variance is not None and variance < -Decimal("0.01"):
            status_word = "overage"
        else:
            status_word = "settled"

        total_expected += expected
        if actual is not None:
            total_actual += actual
        total_in += cash_in
        total_out += cash_out

        if actual is not None and abs((variance or Decimal("0"))) <= Decimal("0.01"):
            settled_count += 1
        elif variance is not None and variance > Decimal("0.01"):
            shortage_count += 1
        elif variance is not None and variance < -Decimal("0.01"):
            overage_count += 1

        shift_reads.append(
            CashSettlementShiftRead(
                id=shift.id,
                status=shift.status,
                user=DailySummaryUserRead(
                    full_name=shift.user.full_name if shift.user else None,
                    username=shift.user.username if shift.user else None,
                ),
                opened_at=shift.opened_at,
                closed_at=shift.closed_at,
                opening_cash=shift.opening_cash or Decimal("0"),
                expected_closing_cash=expected,
                actual_closing_cash=actual,
                variance=variance,
                total_sales=shift.total_sales or Decimal("0"),
                invoice_count=shift.invoice_count or 0,
                discount_total=shift.discount_total or Decimal("0"),
                cash_in_total=cash_in,
                cash_out_total=cash_out,
                net_cash_flow=cash_in - cash_out,
                movements=movement_reads,
                is_settled=(actual is not None and abs((variance or Decimal("0"))) <= Decimal("0.01")),
            )
        )

    summary = CashSettlementSummary(
        total_expected=total_expected,
        total_actual=total_actual,
        total_variance=total_expected - total_actual,
        total_in=total_in,
        total_out=total_out,
        net_flow=total_in - total_out,
        shift_count=len(shifts),
        settled_count=settled_count,
        overage_count=overage_count,
        shortage_count=shortage_count,
    )

    return CashSettlementRead(
        date=target_date,
        shifts=shift_reads,
        summary=summary,
    )


@router.post("/{shift_id}/settle", response_model=SettleShiftResult)
def settle_shift(
    shift_id: int,
    payload: SettleShiftPayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_manager),
):
    """Close the reconciliation loop for one shift: record the cash the
    cashier actually counted, and book a balancing correction movement when
    the count disagrees with the expected till balance.

    Non-voided only: a settled shift's variance becomes an explicit
    `settlement_correction` cash_transactions row so the box ledger stays
    reconcilable day over day.
    """
    shift = db.query(PosShift).filter(PosShift.id == shift_id).first()
    if not shift:
        raise HTTPException(status_code=404, detail="الوردية غير موجودة")
    if shift.status != "closed":
        raise HTTPException(status_code=400, detail="لا يمكن تسوية وردية لم تُغلق بعد")

    from app.crud.core_business import generate_cash_transaction_no

    counted = payload.counted_cash
    expected = shift.expected_closing_cash or Decimal("0")
    previous_actual = shift.actual_closing_cash
    shift.actual_closing_cash = counted
    variance = expected - counted

    correction_id: int | None = None
    if abs(variance) > Decimal("0.01"):
        correction = CashTransaction(
            transaction_no=generate_cash_transaction_no(),
            direction="in" if variance < 0 else "out",
            type="settlement_correction",
            amount=abs(variance),
            payment_method="cash",
            notes=(
                payload.settlement_note
                or f"تسوية وردية #{shift.id}: {'فائض' if variance < 0 else 'عجز'}"
            ),
            user_id=current_user.id,
            created_by_user_id=current_user.id,
            reference_type="pos_shift",
            reference_id=shift.id,
            reference_no=f"SETTLE-{shift.id}",
        )
        db.add(correction)
        db.flush()
        correction_id = correction.id

    db.commit()
    db.refresh(shift)

    return SettleShiftResult(
        shift_id=shift.id,
        expected_closing_cash=expected,
        actual_closing_cash=counted,
        variance=variance,
        correction_transaction_id=correction_id,
        is_settled=abs(variance) <= Decimal("0.01"),
    )


@router.get("")
def list_shifts(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner)
):
    query = db.query(PosShift).options(joinedload(PosShift.user))
    # Supervisory roles audit/reprint any shift; a cashier sees their own only.
    if str(current_user.role or "").lower() not in {"owner", "manager", "admin", "accountant"}:
        query = query.filter(PosShift.user_id == current_user.id)
    return query.order_by(PosShift.id.desc()).all()


@router.get("/total-balance")
def get_total_cash_balance(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner)
):
    """Returns the total expected cash balance in the shop drawer (opening + sales)."""
    # Sum up all currently open shifts
    open_shifts = db.query(PosShift).filter(PosShift.status == "open").all()
    
    total_opening = Decimal("0.00")
    if open_shifts:
        total_opening = sum(Decimal(str(s.opening_cash)) for s in open_shifts)
    
    # Calculate sales for these shifts (drafts excluded; the shared window and
    # arithmetic, so the drawer figure agrees with the shift that is counted).
    # Both bounds must be UTC to line up with the invoice stamps.
    now_utc = utc_now_naive()
    total_sales = Decimal("0.00")
    for s in open_shifts:
        totals = shift_window_totals(
            db,
            user_id=s.user_id,
            start=coerce_naive(s.opened_at) or now_utc,
            end=now_utc,
        )
        # Only cash sales affect the physical drawer
        total_sales += totals["cash_sales"]

    # Return as float to ensure JSON compatibility
    return {"total_balance": float(total_opening + total_sales)}

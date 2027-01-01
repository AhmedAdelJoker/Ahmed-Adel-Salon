from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import and_, func, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

import logging
import json

from datetime import datetime, timedelta
from collections import defaultdict
from decimal import Decimal
from typing import List, Optional

from app.db.session import get_consistent_read_db, get_db
from app.core.config import settings
from app.api.deps import (
    require_cashbox_approver,
    require_cashier_manager_owner,
    require_owner_manager_or_accountant,
    require_roles,
    require_shift_operator,
)
from app.models.user import User
from app.models.pos_shift import PosShift
from app.models.invoice import Invoice
from app.models.invoice_item import InvoiceItem
from app.models.employee import Employee
from app.models.invoice_adjustment_request import InvoiceAdjustmentRequest
from app.models.discount_approval_request import DiscountApprovalRequest
from app.models.expense import Expense
from app.models.cash_transaction import CashTransaction
from app.models.cash_settlement_audit import CashSettlementAudit
from app.models.business_settings import BusinessSettings
from app.schemas.pos_shift import (
    ApproveSettlementPayload,
    ApproveSettlementResult,
    ReopenSettlementPayload,
    ReopenSettlementResult,
    CashSettlementAuditRead,
    CashSettlementArchiveDay,
    CashSettlementArchiveRead,
    CashSettlementDenomination,
    CashSettlementExpense,
    CashSettlementInvoice,
    CashSettlementInvoiceItem,
    CashSettlementMovement,
    CashSettlementRead,
    CashSettlementShiftRead,
    CashSettlementSummary,
    DailySummaryResponse,
    DailySummaryShiftRead,
    DailySummaryTotals,
    DailySummaryUserRead,
    PosShiftClose,
    PosShiftOpen,
    PosShiftRead,
    SettleShiftPayload,
    SettleShiftResult,
)
from app.services.pos_shift_service import (
    CASH_SETTLED_STATUSES,
    auto_close_expired_shifts,
    is_within_working_hours,
    next_closing_moment,
    shift_window_totals,
    shift_window_totals_batch,
)
from app.services.activity_log_service import log_activity
from app.services import report_cache
from app.services.financial_policy import get_financial_policy
from app.core.clock import (
    as_utc_naive,
    coerce_naive,
    DEFAULT_TIMEZONE,
    salon_day_bounds_utc,
    salon_now,
    salon_timezone,
    utc_now_naive,
    utc_to_salon_naive,
)
from app.core.errors import http_error
from app.core.roles import is_role_allowed, normalize_role
from app.services.manager_approval_service import (
    PURPOSE_SHIFT_CLOSE,
    consume_manager_approval,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/pos-shifts", tags=["POS Shifts"])

# Roles that may act on the salon's single open shift when it belongs to
# somebody else (mirrors the fallback in `app.api.deps.get_current_active_shift`).
SHIFT_SUPERVISOR_ROLES = {"manager", "owner", "admin"}


def _current_shift_for(db: Session, current_user: User) -> Optional[PosShift]:
    """The open shift this user acts on.

    Own shift wins. A supervisor with no shift of their own falls back to
    the salon's open shift: otherwise a manager saw "no shift open" (and the
    open-shift form) while a cashier's shift was running, could not close it
    from the POS, and the drawer stayed locked with nobody able to settle it.
    Cashiers never see anybody else's shift here -- `close_shift` would refuse
    them anyway, and the till must not pretend they own it.
    """
    own_shift = (
        db.query(PosShift)
        .options(joinedload(PosShift.user))
        .filter(PosShift.user_id == current_user.id, PosShift.status == "open")
        .first()
    )
    if own_shift is not None:
        return own_shift
    if normalize_role(current_user.role) in SHIFT_SUPERVISOR_ROLES:
        return (
            db.query(PosShift)
            .options(joinedload(PosShift.user))
            .filter(PosShift.status == "open")
            .first()
        )
    return None


@router.post("/auto-close-expired")
def auto_close_expired_shifts_endpoint(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant)
):
    """Trigger global auto-close check for all shifts."""
    count = auto_close_expired_shifts(db)
    return {"status": "ok", "closed_shifts": count}

@router.get("/current", response_model=Optional[PosShiftRead])
def get_current_shift(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_shift_operator)
):
    # Proactively check and close all expired shifts
    auto_close_expired_shifts(db)

    return _current_shift_for(db, current_user)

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

    shift = _current_shift_for(db, current_user)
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
        # Same attribution as close_shift: the shift link wins, NULL-link rows
        # fall back to creator+window. Without it the live "expected" tile and
        # the stamped close figure could disagree on a shift that carries
        # invoices raised by another operator.
        shift_id=shift.id,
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


@router.post("/open", response_model=PosShiftRead)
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
        if normalize_role(current_user.role) not in SHIFT_OVERRIDE_ROLES:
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
        opened_by_user_id=current_user.id,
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
            shift_id=shift.id,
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
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_shift_operator)
):
    # Serialise concurrent closes on engines with row locks; without this two
    # requests could both compute totals and stamp the same open shift closed.
    from app.core.locking import lock_one

    shift = lock_one(db, PosShift, shift_id)
    if not shift:
        raise HTTPException(status_code=404, detail="الوردية غير موجودة")
    if normalize_role(current_user.role) == "cashier" and shift.user_id != current_user.id:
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

    actual_closing_cash = payload.counted_cash.quantize(Decimal("0.01"))
    expected_closing_cash = totals["expected_closing_cash"].quantize(Decimal("0.01"))
    if payload.denominations_json is not None:
        denom_total = _denominations_total(payload.denominations_json)
        if denom_total is not None and abs(denom_total - actual_closing_cash) > Decimal("0.01"):
            raise HTTPException(
                status_code=400,
                detail="مجموع الفئات النقدية لا يطابق النقدية المحصودة",
            )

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
    variance = expected_closing_cash - actual_closing_cash
    close_reviewer = None
    if discrepancy_limit > 0 and abs(variance) > discrepancy_limit:
        closing_note = str(payload.closing_note or "").strip()
        if not closing_note:
            raise http_error(
                400,
                "SHIFT_DISCREPANCY_NOTE_REQUIRED",
                "العجز/الزيادة تجاوزت الحد المسموح — اذكر السبب في ملاحظة الإغلاق",
            )
        if normalize_role(current_user.role) not in managed_roles:
            approver = consume_manager_approval(
                db,
                payload.approval_token,
                purpose=PURPOSE_SHIFT_CLOSE,
                requester_id=int(current_user.id),
            )
            close_reviewer = approver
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

    if (
        close_reviewer is None
        and discrepancy_limit > 0
        and abs(variance) > discrepancy_limit
        and normalize_role(current_user.role) in managed_roles
    ):
        close_reviewer = current_user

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
                PosShift.close_reason: "manual",
                PosShift.closed_by_user_id: current_user.id,
                PosShift.denominations_json: payload.denominations_json,
                PosShift.discrepancy_note: payload.discrepancy_note,
                PosShift.manager_reviewed_by_user_id: close_reviewer.id if close_reviewer else None,
                PosShift.manager_review_note: (
                    payload.manager_review_note or payload.closing_note
                    if close_reviewer else None
                ),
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

    _ensure_settlement_month_open(db, shift, "إغلاق الوردية وتسجيل قيد التصحيح")
    _record_shift_settlement(
        db,
        shift=shift,
        expected=expected_closing_cash,
        counted=actual_closing_cash,
        note=str(payload.closing_note or "").strip() or None,
        actor=current_user,
        occurred_at=closing_at,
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
    if normalize_role(current_user.role) == "cashier" and shift.user_id != current_user.id:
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
        # Same attribution as the live tile and close_shift.
        shift_id=shift.id,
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
    current_user: User = Depends(require_owner_manager_or_accountant)
):
    if date_str:
        try:
            target_date = datetime.strptime(date_str, "%Y-%m-%d").date()
        except ValueError:
            raise HTTPException(status_code=400, detail="صيغة التاريخ غير صحيحة. استخدم YYYY-MM-DD")
    else:
        target_date = salon_now().date()

    # Past days are effectively immutable between edits, and the archive
    # view asks for up to 90 of them — cache finished days briefly. Today
    # (live shifts) and future days are never cached.
    _daily_cache_key = None
    if target_date < salon_now().date():
        _daily_cache_key = report_cache.make_key("daily-summary", target_date.isoformat())
        _cached_summary = report_cache.get(_daily_cache_key)
        if _cached_summary is not None:
            return _cached_summary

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
            Invoice.is_voided == False,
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
            Invoice.is_voided == False,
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

    # One batched pass for every window this day needs — live totals for
    # open shifts and the per-day slice of midnight-spanning closed ones —
    # instead of three queries per shift through shift_window_totals.
    _batch_windows = []
    _batch_index_by_shift: dict[int, int] = {}
    for _shift in shifts:
        _opened = coerce_naive(_shift.opened_at) or start_of_day
        if _shift.status == "open":
            _batch_index_by_shift[_shift.id] = len(_batch_windows)
            _batch_windows.append(
                {"user_id": _shift.user_id, "start": _opened, "end": end_of_day, "shift_id": _shift.id}
            )
        else:
            _closed_at = coerce_naive(_shift.closed_at)
            if _opened.date() and _closed_at and _opened.date() != _closed_at.date():
                _batch_index_by_shift[_shift.id] = len(_batch_windows)
                _batch_windows.append(
                    {
                        "user_id": _shift.user_id,
                        "start": max(_opened, start_of_day) if _opened else start_of_day,
                        "end": min(_closed_at, end_of_day) if _closed_at else end_of_day,
                        "shift_id": _shift.id,
                    }
                )
    _batch_totals = shift_window_totals_batch(db, _batch_windows) if _batch_windows else []

    def _totals_for(shift_id: int):
        idx = _batch_index_by_shift.get(shift_id)
        return _batch_totals[idx] if idx is not None else None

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
            totals = _totals_for(shift.id) or shift_window_totals(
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
            per_day = _totals_for(shift.id) or shift_window_totals(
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
            func.coalesce(
                func.nullif(func.lower(func.trim(CashTransaction.payment_method)), ""),
                "cash",
            ) == "cash",
        )
        .group_by(CashTransaction.direction)
        .all()
    ):
        if direction == "in":
            cash_in_total += Decimal(str(amount or 0))
        elif direction == "out":
            cash_out_total += Decimal(str(amount or 0))
    net_cash_flow = cash_in_total - cash_out_total

    result = DailySummaryResponse(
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
    if _daily_cache_key is not None:
        report_cache.set(_daily_cache_key, result, ttl_seconds=120)
    return result

@router.get("/daily-summary-archive", response_model=list[DailySummaryResponse])
def get_daily_summary_archive(
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    limit: int = 30,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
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


def _settlement_audit_read(audit: CashSettlementAudit) -> CashSettlementAuditRead:
    actor = audit.created_by
    return CashSettlementAuditRead(
        action=audit.action,
        expected_closing_cash=audit.expected_closing_cash,
        actual_closing_cash=audit.actual_closing_cash,
        variance=audit.variance,
        variance_reason=audit.variance_reason,
        note=audit.note,
        correction_transaction_id=audit.correction_transaction_id,
        created_at=audit.created_at,
        created_by_user_id=audit.created_by_user_id,
        created_by_name=actor.full_name if actor else None,
        created_by_username=actor.username if actor else None,
    )


def _can_manage_settlement(user: User) -> bool:
    return is_role_allowed(user.role, "admin", "owner", "manager")


def _person_name(user: User | None) -> str | None:
    if user is None:
        return None
    return user.full_name or user.username


def _legacy_shift_id(
    *,
    timestamp: datetime | None,
    creator_id: int | None,
    shifts: list[PosShift],
) -> int | None:
    if timestamp is None or creator_id is None:
        return None
    stamp = coerce_naive(timestamp)
    candidates = [
        shift.id
        for shift in shifts
        if shift.user_id == creator_id
        and stamp >= (coerce_naive(shift.opened_at) - timedelta(seconds=1))
        and stamp <= (coerce_naive(shift.closed_at) + timedelta(seconds=1))
    ]
    return candidates[0] if len(candidates) == 1 else None


def _denomination_reads(value: str | None) -> list[CashSettlementDenomination]:
    if not value:
        return []
    try:
        counts = json.loads(value)
    except (TypeError, json.JSONDecodeError):
        return []
    if not isinstance(counts, dict):
        return []

    rows: list[CashSettlementDenomination] = []
    for raw_denomination, count in counts.items():
        if isinstance(count, bool) or not isinstance(count, int) or count < 0:
            continue
        try:
            denomination = Decimal(str(raw_denomination))
        except Exception:
            continue
        if not denomination.is_finite() or denomination <= 0:
            continue
        if denomination != denomination.quantize(Decimal("0.01")):
            continue
        rows.append(
            CashSettlementDenomination(
                denomination=denomination.quantize(Decimal("0.01")),
                count=count,
                total=(denomination * count).quantize(Decimal("0.01")),
            )
        )
    return sorted(rows, key=lambda row: row.denomination, reverse=True)


def _denominations_total(value: str | None) -> Decimal | None:
    rows = _denomination_reads(value)
    if not value or not value.strip():
        return None
    if not rows:
        # Non-empty but unparsable/invalid after normalization should not be treated as zero.
        return Decimal("0.00")
    return sum((row.total for row in rows), Decimal("0.00")).quantize(Decimal("0.01"))


def _settlement_expense_read(expense: Expense) -> CashSettlementExpense:
    return CashSettlementExpense(
        id=expense.id,
        title=expense.title or expense.description,
        category=expense.category,
        amount=Decimal(str(expense.amount or 0)),
        payment_method=expense.payment_method,
        status=expense.status,
        business_date=expense.business_date,
        created_at=expense.created_at,
        recipient_name=expense.recipient_name,
        cash_transaction_id=expense.cash_transaction_id,
        created_by_name=_person_name(expense.created_by_user),
    )


def _record_shift_settlement(
    db: Session,
    *,
    shift: PosShift,
    expected: Decimal,
    counted: Decimal,
    note: str | None,
    actor: User,
    occurred_at: datetime,
) -> tuple[CashSettlementAudit, Decimal]:
    """Persist the count, its immutable audit and any cash correction atomically."""
    from app.crud.core_business import apply_cashbox_delta, generate_cash_transaction_no

    counted = counted.quantize(Decimal("0.01"))
    expected = expected.quantize(Decimal("0.01"))
    variance = expected - counted
    correction_id: int | None = None
    if abs(variance) > Decimal("0.01"):
        correction_direction = "in" if variance < 0 else "out"
        # Phase 0: the correction used to be hand-built here, bypassing
        # create_cash_transaction entirely — no balance_after (NULL) and
        # a backdated row, which silently broke the balance chain for
        # every movement after it. It now goes through the same locked
        # vault delta as every other movement. No overdraft refusal: a
        # shortage is recorded reality, the count already happened.
        balance_after = apply_cashbox_delta(
            db, "cash", correction_direction, abs(variance)
        )
        correction = CashTransaction(
            transaction_no=generate_cash_transaction_no(),
            direction=correction_direction,
            type="settlement_correction",
            amount=abs(variance),
            balance_after=balance_after,
            payment_method="cash",
            notes=note or f"تسوية وردية #{shift.id}: {'فائض' if variance < 0 else 'عجز'}",
            user_id=actor.id,
            created_by_user_id=actor.id,
            shift_id=shift.id,
            reference_type="pos_shift",
            reference_id=shift.id,
            reference_no=f"SETTLE-{shift.id}",
            transaction_date=coerce_naive(occurred_at),
        )
        db.add(correction)
        db.flush()
        from app.services.cashbox_reconciliation_service import record_movement_aggregate

        record_movement_aggregate(db, correction, sign=1)
        correction_id = correction.id

    audit = CashSettlementAudit(
        shift_id=shift.id,
        action="settled",
        expected_closing_cash=expected,
        actual_closing_cash=counted,
        variance=variance,
        note=note,
        correction_transaction_id=correction_id,
        created_by_user_id=actor.id,
    )
    db.add(audit)
    db.flush()
    log_activity(
        db,
        user_id=actor.id,
        action="cash_settlement_recorded",
        entity_type="pos_shift",
        entity_id=str(shift.id),
        description=(
            f"تسوية وردية #{shift.id}: المتوقع {expected}، "
            f"المحصود {counted}، الفارق {variance}"
        ),
        commit=False,
    )
    return audit, variance


@router.get("/cash-settlement", response_model=CashSettlementRead)
def get_cash_settlement(
    date_str: Optional[str] = None,  # YYYY-MM-DD
    detail: str = "full",  # full | summary (summary strips ledgers, keeps totals/audits)
    db: Session = Depends(get_consistent_read_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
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
        .options(
            joinedload(PosShift.user),
            joinedload(PosShift.opened_by),
            joinedload(PosShift.closed_by),
            joinedload(PosShift.manager_reviewed_by),
        )
        .filter(
            PosShift.closed_at >= start_of_day,
            PosShift.closed_at <= end_of_day,
        )
        .order_by(PosShift.opened_at)
        .all()
    )

    can_manage = _can_manage_settlement(current_user)
    if not shifts:
        return CashSettlementRead(
            date=target_date,
            shifts=[],
            summary=CashSettlementSummary(),
            can_settle=can_manage,
            can_approve=can_manage,
        )

    shift_ids = [shift.id for shift in shifts]
    audit_rows = (
        db.query(CashSettlementAudit)
        .options(joinedload(CashSettlementAudit.created_by))
        .filter(CashSettlementAudit.shift_id.in_(shift_ids))
        .order_by(CashSettlementAudit.created_at, CashSettlementAudit.id)
        .all()
    )
    from app.services.cash_settlement_service import current_cycle_audits

    audits_by_shift: dict[int, list[CashSettlementAudit]] = defaultdict(list)
    for audit in audit_rows:
        audits_by_shift[audit.shift_id].append(audit)

    range_start = min(
        coerce_naive(shift.opened_at) for shift in shifts
    ) - timedelta(seconds=1)
    range_end = max(
        coerce_naive(shift.closed_at) for shift in shifts
    ) + timedelta(seconds=1)

    invoice_rows = (
        db.query(Invoice)
        .options(joinedload(Invoice.created_by_user))
        .filter(
            Invoice.is_draft == False,  # noqa: E712
            Invoice.is_voided == False,  # noqa: E712
            or_(
                Invoice.shift_id.in_(shift_ids),
                and_(
                    Invoice.shift_id.is_(None),
                    Invoice.created_at >= range_start,
                    Invoice.created_at <= range_end,
                ),
            ),
        )
        .order_by(Invoice.created_at, Invoice.id)
        .all()
    )
    invoice_shift_by_id: dict[int, int] = {}
    invoices_by_shift: dict[int, list[Invoice]] = defaultdict(list)
    for invoice in invoice_rows:
        shift_id = invoice.shift_id or _legacy_shift_id(
            timestamp=invoice.created_at,
            creator_id=invoice.created_by_user_id,
            shifts=shifts,
        )
        if shift_id in shift_ids:
            invoice_shift_by_id[invoice.id] = shift_id
            invoices_by_shift[shift_id].append(invoice)

    expense_rows = (
        db.query(Expense)
        .options(joinedload(Expense.created_by_user))
        .filter(
            or_(
                Expense.shift_id.in_(shift_ids),
                and_(
                    Expense.shift_id.is_(None),
                    Expense.created_at >= range_start,
                    Expense.created_at <= range_end,
                ),
            )
        )
        .order_by(Expense.created_at, Expense.id)
        .all()
    )
    expense_shift_by_id: dict[int, int] = {}
    expenses_by_shift: dict[int, list[Expense]] = defaultdict(list)
    for expense in expense_rows:
        shift_id = expense.shift_id or _legacy_shift_id(
            timestamp=expense.created_at,
            creator_id=expense.created_by_user_id,
            shifts=shifts,
        )
        if shift_id in shift_ids:
            expense_shift_by_id[expense.id] = shift_id
            expenses_by_shift[shift_id].append(expense)

    invoice_ids = list(invoice_shift_by_id)
    items_by_invoice: dict[int, list[CashSettlementInvoiceItem]] = defaultdict(list)
    if invoice_ids:
        item_rows = (
            db.query(InvoiceItem, Employee.full_name, Employee.display_name)
            .outerjoin(Employee, Employee.id == InvoiceItem.employee_id)
            .filter(InvoiceItem.invoice_id.in_(invoice_ids))
            .order_by(InvoiceItem.invoice_id, InvoiceItem.id)
            .all()
        )
        for item, employee_name, display_name in item_rows:
            items_by_invoice[item.invoice_id].append(
                CashSettlementInvoiceItem(
                    name=item.service_name,
                    item_type="product" if item.product_id else "service",
                    quantity=item.quantity or 1,
                    unit_price=Decimal(str(item.unit_price or 0)),
                    total_price=Decimal(str(item.total_price or 0)),
                    employee_name=employee_name or display_name,
                )
            )

    movement_rows = (
        db.query(PosShift.id.label("candidate_shift_id"), CashTransaction)
        .join(
            CashTransaction,
            or_(
                CashTransaction.shift_id == PosShift.id,
                and_(
                    CashTransaction.shift_id.is_(None),
                    or_(
                        and_(
                            CashTransaction.transaction_date >= range_start,
                            CashTransaction.transaction_date <= range_end,
                        ),
                        and_(
                            CashTransaction.reference_type == "pos_shift",
                            CashTransaction.reference_id == PosShift.id,
                        ),
                    ),
                ),
            ),
        )
        .options(
            joinedload(CashTransaction.created_by_user),
            joinedload(CashTransaction.user),
        )
        .filter(
            PosShift.id.in_(shift_ids),
            CashTransaction.is_voided == False,  # noqa: E712
        )
        .order_by(CashTransaction.transaction_date, CashTransaction.id)
        .all()
    )
    movements_by_id: dict[int, CashTransaction] = {}
    for _candidate_shift_id, movement in movement_rows:
        movements_by_id[movement.id] = movement

    movements_by_shift: dict[int, list[CashTransaction]] = defaultdict(list)
    for movement in movements_by_id.values():
        shift_id = movement.shift_id
        if shift_id not in shift_ids and movement.reference_type == "pos_shift":
            shift_id = movement.reference_id
        if shift_id not in shift_ids and movement.reference_type == "invoice":
            shift_id = invoice_shift_by_id.get(movement.reference_id)
        if shift_id not in shift_ids and movement.reference_type == "expense":
            shift_id = expense_shift_by_id.get(movement.reference_id)
        if shift_id not in shift_ids:
            stamp = coerce_naive(movement.transaction_date)
            candidates = [
                shift.id
                for shift in shifts
                if stamp is not None
                and stamp >= (coerce_naive(shift.opened_at) - timedelta(seconds=1))
                and stamp <= (coerce_naive(shift.closed_at) + timedelta(seconds=1))
            ]
            if len(candidates) == 1:
                shift_id = candidates[0]
            elif candidates:
                actor_id = movement.created_by_user_id or movement.user_id
                actor_matches = [
                    candidate
                    for candidate in candidates
                    if next(
                        shift.user_id == actor_id
                        for shift in shifts
                        if shift.id == candidate
                    )
                ]
                if len(actor_matches) == 1:
                    shift_id = actor_matches[0]
        if shift_id in shift_ids:
            movements_by_shift[shift_id].append(movement)

    shift_reads: list[CashSettlementShiftRead] = []
    total_expected = Decimal("0")
    total_expected_counted = Decimal("0")
    total_actual = Decimal("0")
    total_in = Decimal("0")
    total_out = Decimal("0")
    settled_count = 0
    overage_count = 0
    shortage_count = 0
    approved_count = 0
    pending_approval_count = 0
    legacy_settlement_count = 0

    for shift in shifts:
        movements = sorted(
            movements_by_shift.get(shift.id, []),
            key=lambda movement: (
                coerce_naive(movement.transaction_date) or datetime.min,
                movement.id,
            ),
        )
        shift_invoices = invoices_by_shift.get(shift.id, [])
        shift_expenses = expenses_by_shift.get(shift.id, [])
        settled_expenses = [
            expense
            for expense in shift_expenses
            if expense.status in CASH_SETTLED_STATUSES
        ]
        pending_expenses = [
            expense
            for expense in shift_expenses
            if (expense.status or "").strip().lower() in ("pending_audit", "pending")
        ]

        invoice_reads: list[CashSettlementInvoice] = []
        cash_sales = Decimal("0")
        card_sales = Decimal("0")
        split_sales = Decimal("0")
        discount_total = Decimal("0")
        service_count = 0
        product_count = 0
        for invoice in shift_invoices:
            amount = Decimal(str(invoice.total_amount or 0))
            discount_total += Decimal(str(invoice.discount_amount or 0))
            method = str(invoice.payment_method or "cash").strip().lower()
            if method == "cash":
                cash_sales += amount
            elif method == "card":
                card_sales += amount
            else:
                split_sales += amount
            items = items_by_invoice.get(invoice.id, [])
            service_count += sum(
                item.quantity
                for item in items
                if item.item_type == "service"
            )
            product_count += sum(
                item.quantity
                for item in items
                if item.item_type == "product"
            )
            invoice_reads.append(
                CashSettlementInvoice(
                    id=invoice.id,
                    invoice_no=invoice.invoice_no,
                    created_at=invoice.created_at,
                    payment_method=invoice.payment_method,
                    subtotal_amount=Decimal(str(invoice.subtotal_amount or 0)),
                    discount_amount=Decimal(str(invoice.discount_amount or 0)),
                    tax_amount=Decimal(str(invoice.tax_amount or 0)),
                    total_amount=amount,
                    service_count=sum(
                        item.quantity
                        for item in items
                        if item.item_type == "service"
                    ),
                    product_count=sum(
                        item.quantity
                        for item in items
                        if item.item_type == "product"
                    ),
                    cashier_name=_person_name(invoice.created_by_user),
                    items=items,
                )
            )

        total_expenses = sum(
            (Decimal(str(expense.amount or 0)) for expense in settled_expenses),
            Decimal("0"),
        )
        cash_expenses = sum(
            (
                Decimal(str(expense.amount or 0))
                for expense in settled_expenses
                if str(expense.payment_method or "cash").strip().lower() == "cash"
            ),
            Decimal("0"),
        )
        pending_total = sum(
            (Decimal(str(expense.amount or 0)) for expense in pending_expenses),
            Decimal("0"),
        )

        cash_in = Decimal("0")
        cash_out = Decimal("0")
        movement_reads: list[CashSettlementMovement] = []
        for m in movements:
            amount = Decimal(str(m.amount or 0))
            is_cash = str(m.payment_method or "cash").strip().lower() == "cash"
            if is_cash and m.direction == "in":
                cash_in += amount
            elif is_cash and m.direction == "out":
                cash_out += amount
            actor = m.created_by_user or m.user
            movement_reads.append(
                CashSettlementMovement(
                    id=m.id,
                    transaction_no=m.transaction_no,
                    direction=m.direction,
                    type=m.type,
                    amount=amount,
                    payment_method=m.payment_method,
                    reference_type=m.reference_type,
                    reference_id=m.reference_id,
                    reference_no=m.reference_no,
                    notes=m.notes,
                    transaction_date=m.transaction_date,
                    balance_after=(
                        Decimal(str(m.balance_after))
                        if m.balance_after is not None
                        else None
                    ),
                    shift_id=m.shift_id,
                    created_by_user_id=m.created_by_user_id or m.user_id,
                    created_by_name=_person_name(actor),
                    created_by_username=actor.username if actor else None,
                )
            )

        expected = Decimal(str(shift.expected_closing_cash or 0))
        actual = (
            Decimal(str(shift.actual_closing_cash))
            if shift.actual_closing_cash is not None
            else None
        )
        variance = (expected - actual) if actual is not None else None
        settlement_audit, approval_audit, reopened_audit = current_cycle_audits(
            audits_by_shift.get(shift.id, [])
        )
        approval_status = (
            "not_counted"
            if actual is None
            else "approved"
            if approval_audit is not None
            else "pending"
        )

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
            total_expected_counted += expected
            total_actual += actual
        total_in += cash_in
        total_out += cash_out

        if actual is not None and abs((variance or Decimal("0"))) <= Decimal("0.01"):
            settled_count += 1
        elif variance is not None and variance > Decimal("0.01"):
            shortage_count += 1
        elif variance is not None and variance < -Decimal("0.01"):
            overage_count += 1

        if approval_status == "approved":
            approved_count += 1
        elif approval_status == "pending":
            pending_approval_count += 1
            if settlement_audit is None:
                legacy_settlement_count += 1

        shift_reads.append(
            CashSettlementShiftRead(
                id=shift.id,
                status=shift.status,
                user=(
                    DailySummaryUserRead(
                        full_name=shift.user.full_name,
                        username=shift.user.username,
                    )
                    if shift.user
                    else None
                ),
                opened_at=shift.opened_at,
                closed_at=shift.closed_at,
                opening_cash=Decimal(str(shift.opening_cash or 0)),
                expected_closing_cash=expected,
                actual_closing_cash=actual,
                variance=variance,
                total_sales=(
                    cash_sales + card_sales + split_sales
                    if shift_invoices
                    else Decimal(str(shift.total_sales or 0))
                ),
                invoice_count=(
                    len(shift_invoices)
                    if shift_invoices
                    else shift.invoice_count or 0
                ),
                discount_total=(
                    discount_total
                    if shift_invoices
                    else Decimal(str(shift.discount_total or 0))
                ),
                opening_note=shift.opening_note,
                closing_note=shift.closing_note,
                close_reason=shift.close_reason,
                discrepancy_note=shift.discrepancy_note,
                denominations=_denomination_reads(shift.denominations_json),
                opened_by_user_id=shift.opened_by_user_id,
                opened_by_name=_person_name(shift.opened_by),
                closed_by_user_id=shift.closed_by_user_id,
                closed_by_name=_person_name(shift.closed_by),
                manager_reviewed_by_user_id=shift.manager_reviewed_by_user_id,
                manager_reviewed_by_name=_person_name(shift.manager_reviewed_by),
                manager_review_note=shift.manager_review_note,
                cash_sales=cash_sales,
                card_sales=card_sales,
                split_sales=split_sales,
                service_count=service_count,
                product_count=product_count,
                total_expenses=total_expenses,
                cash_expenses=cash_expenses,
                pending_expenses_total=pending_total,
                pending_expenses_count=len(pending_expenses),
                invoices=[] if detail == "summary" else invoice_reads,
                expenses=[]
                if detail == "summary"
                else [_settlement_expense_read(expense) for expense in settled_expenses],
                pending_expenses=[]
                if detail == "summary"
                else [_settlement_expense_read(expense) for expense in pending_expenses],
                cash_in_total=cash_in,
                cash_out_total=cash_out,
                net_cash_flow=cash_in - cash_out,
                movements=[] if detail == "summary" else movement_reads,
                is_settled=(actual is not None and abs((variance or Decimal("0"))) <= Decimal("0.01")),
                settlement_audit=_settlement_audit_read(settlement_audit) if settlement_audit else None,
                approval_audit=_settlement_audit_read(approval_audit) if approval_audit else None,
                reopen_audit=_settlement_audit_read(reopened_audit) if reopened_audit else None,
                approval_status=approval_status,
            )
        )

    summary = CashSettlementSummary(
        total_expected=total_expected,
        total_expected_counted=total_expected_counted,
        total_actual=total_actual,
        total_variance=total_expected_counted - total_actual,
        total_in=total_in,
        total_out=total_out,
        net_flow=total_in - total_out,
        shift_count=len(shifts),
        settled_count=settled_count,
        overage_count=overage_count,
        shortage_count=shortage_count,
        approved_count=approved_count,
        pending_approval_count=pending_approval_count,
        legacy_settlement_count=legacy_settlement_count,
    )

    return CashSettlementRead(
        date=target_date,
        shifts=shift_reads,
        summary=summary,
        can_settle=can_manage,
        can_approve=can_manage,
    )


@router.get("/cash-settlement/shifts/{shift_id}/detail", response_model=CashSettlementShiftRead)
def get_cash_settlement_shift_detail(
    shift_id: int,
    db: Session = Depends(get_consistent_read_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    """One shift's full settlement ledger (invoices, expenses, movements).

    Restored after the cash-settlement refactor dropped it while the
    frontend drawer still consumes it: delegates to the day assembly so
    legacy attribution (shift-less invoices/expenses/movements) matches
    the list exactly. Unknown shift → 404; still-open shift → 400.
    """
    shift = db.query(PosShift).filter(PosShift.id == shift_id).first()
    if shift is None:
        raise HTTPException(status_code=404, detail="Shift not found")
    if shift.closed_at is None or str(shift.status or "").lower() == "open":
        raise HTTPException(status_code=400, detail="Shift is still open — settlement detail is available after closing")

    target_date = utc_to_salon_naive(shift.closed_at).date()
    settlement = get_cash_settlement(
        date_str=target_date.isoformat(),
        db=db,
        current_user=current_user,
    )
    for shift_read in settlement.shifts:
        if shift_read.id == shift_id:
            return shift_read
    raise HTTPException(status_code=404, detail="Shift not found")


@router.get("/cash-settlement/archive", response_model=CashSettlementArchiveRead)
def get_cash_settlement_archive(
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    db: Session = Depends(get_consistent_read_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    """Per-day drawer-settlement status for an archive strip.

    A light aggregation over closed shifts: counts, expected/actual totals and
    the worst state of the day. It deliberately does not build the full
    movement ledger per day (that stays one request when a day is opened).
    The window is capped at 31 days so the archive cannot fan out.
    """
    today = salon_now().date()
    try:
        end = datetime.strptime(end_date, "%Y-%m-%d").date() if end_date else today
        start = (
            datetime.strptime(start_date, "%Y-%m-%d").date()
            if start_date
            else end - timedelta(days=30)
        )
    except ValueError:
        raise HTTPException(
            status_code=400,
            detail="صيغة التاريخ غير صحيحة. استخدم YYYY-MM-DD",
        )
    if start > end:
        start, end = end, start
    if (end - start).days + 1 > 31:
        start = end - timedelta(days=30)

    range_start, _ = salon_day_bounds_utc(start)
    _, range_end = salon_day_bounds_utc(end)
    shifts = (
        db.query(PosShift)
        .filter(
            PosShift.closed_at >= range_start,
            PosShift.closed_at <= range_end,
        )
        .all()
    )

    shift_ids = [shift.id for shift in shifts]
    approved_ids: set[int] = set()
    if shift_ids:
        audits = (
            db.query(CashSettlementAudit)
            .filter(
                CashSettlementAudit.shift_id.in_(shift_ids),
                CashSettlementAudit.action == "approved",
            )
            .all()
        )
        approved_ids = {audit.shift_id for audit in audits}

    buckets: dict[date, dict] = defaultdict(
        lambda: {
            "shift_count": 0,
            "counted_count": 0,
            "approved_count": 0,
            "pending_approval_count": 0,
            "shortage_count": 0,
            "overage_count": 0,
            "expected_total": Decimal("0"),
            "expected_counted_total": Decimal("0"),
            "actual_total": Decimal("0"),
        }
    )
    for shift in shifts:
        if shift.closed_at is None:
            continue
        local_day = utc_to_salon_naive(shift.closed_at).date()
        bucket = buckets[local_day]
        bucket["shift_count"] += 1
        actual = (
            Decimal(str(shift.actual_closing_cash))
            if shift.actual_closing_cash is not None
            else None
        )
        expected = Decimal(str(shift.expected_closing_cash or 0))
        bucket["expected_total"] += expected
        if actual is None:
            continue
        variance = expected - actual
        bucket["counted_count"] += 1
        bucket["expected_counted_total"] += expected
        bucket["actual_total"] += actual
        if variance > Decimal("0.01"):
            bucket["shortage_count"] += 1
        elif variance < -Decimal("0.01"):
            bucket["overage_count"] += 1
        if shift.id in approved_ids:
            bucket["approved_count"] += 1
        else:
            bucket["pending_approval_count"] += 1

    days: list[CashSettlementArchiveDay] = []
    cursor = end
    while cursor >= start:
        bucket = buckets.get(cursor)
        if bucket is None:
            days.append(CashSettlementArchiveDay(date=cursor))
            cursor -= timedelta(days=1)
            continue
        shift_count = int(bucket["shift_count"])
        counted_count = int(bucket["counted_count"])
        approved_count = int(bucket["approved_count"])
        if shift_count == 0:
            status_word = "no_shifts"
        elif counted_count == 0:
            status_word = "unsettled"
        elif bucket["shortage_count"]:
            status_word = "shortage"
        elif bucket["overage_count"]:
            status_word = "overage"
        elif approved_count >= counted_count:
            status_word = "approved"
        elif counted_count < shift_count:
            status_word = "partial"
        else:
            status_word = "pending_approval"
        expected_total = bucket["expected_total"]
        actual_total = bucket["actual_total"]
        days.append(
            CashSettlementArchiveDay(
                date=cursor,
                shift_count=shift_count,
                counted_count=counted_count,
                approved_count=approved_count,
                pending_approval_count=int(bucket["pending_approval_count"]),
                shortage_count=int(bucket["shortage_count"]),
                overage_count=int(bucket["overage_count"]),
                expected_total=expected_total,
                expected_counted_total=bucket["expected_counted_total"],
                actual_total=actual_total,
                variance_total=bucket["expected_counted_total"] - actual_total,
                status=status_word,
            )
        )
        cursor -= timedelta(days=1)

    return CashSettlementArchiveRead(start_date=start, end_date=end, days=days)


def _ensure_settlement_month_open(db: Session, shift: PosShift, operation: str) -> None:
    """Settlement corrections book into the salon month of `PosShift.closed_at`.

    Use the salon wall-clock day (not the raw UTC stamp) so a correction near
    Cairo midnight is gated by the month the cashbox statement sums it into.
    The same `MonthClosure` guard protects manual cash movements and expenses.
    """
    from app.services.expense_governance import ensure_month_open

    stamp = as_utc_naive(shift.closed_at or utc_now_naive())
    ensure_month_open(db, utc_to_salon_naive(stamp).date(), operation)


@router.post("/{shift_id}/settle", response_model=SettleShiftResult)
def settle_shift(
    shift_id: int,
    payload: SettleShiftPayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashbox_approver),
):
    """Close the reconciliation loop for one shift: record the cash the
    cashier actually counted, and book a balancing correction movement when
    the count disagrees with the expected till balance.

    Non-voided only: a settled shift's variance becomes an explicit
    `settlement_correction` cash_transactions row so the box ledger stays
    reconcilable day over day.
    """
    shift = db.query(PosShift).filter(PosShift.id == shift_id).with_for_update().first()
    if not shift:
        raise HTTPException(status_code=404, detail="الوردية غير موجودة")
    if shift.status != "closed":
        raise HTTPException(status_code=400, detail="لا يمكن تسوية وردية لم تُغلق بعد")
    if shift.actual_closing_cash is not None:
        raise HTTPException(
            status_code=409,
            detail="تم تسجيل النقدية المحصودة لهذه الوردية من قبل",
        )
    _ensure_settlement_month_open(db, shift, "تسوية الوردية وتسجيل قيد التصحيح")
    counted = payload.counted_cash.quantize(Decimal("0.01"))
    expected = (shift.expected_closing_cash or Decimal("0")).quantize(Decimal("0.01"))
    settlement_note = str(payload.settlement_note or "").strip() or None
    if payload.denominations_json is not None:
        denom_total = _denominations_total(payload.denominations_json)
        if denom_total is not None and abs(denom_total - counted) > Decimal("0.01"):
            raise HTTPException(
                status_code=400,
                detail="مجموع الفئات النقدية لا يطابق النقدية المحصودة",
            )
    variance_preview = expected - counted
    variance_reason = str(payload.variance_reason or "").strip() or None
    if abs(variance_preview) > Decimal("0.01"):
        if not variance_reason:
            raise HTTPException(
                status_code=400,
                detail="اذكر سبب الفارق بين المتوقع والمحصود",
            )
        if variance_reason == "other" and not settlement_note:
            raise HTTPException(
                status_code=400,
                detail="اذكر ملاحظة عند اختيار سبب آخر للفارق",
            )
    shift.actual_closing_cash = counted
    if payload.denominations_json is not None:
        shift.denominations_json = payload.denominations_json
    if payload.discrepancy_note is not None:
        shift.discrepancy_note = payload.discrepancy_note
    from app.services.cash_settlement_service import record_shift_settlement

    audit, variance = record_shift_settlement(
        db,
        shift=shift,
        expected=expected,
        counted=counted,
        note=settlement_note,
        variance_reason=variance_reason,
        actor=current_user,
        occurred_at=shift.closed_at or utc_now_naive(),
    )
    correction_id = audit.correction_transaction_id
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        persisted = (
            db.query(PosShift.actual_closing_cash)
            .filter(PosShift.id == shift.id)
            .scalar()
        )
        if persisted is not None:
            raise HTTPException(
                status_code=409,
                detail="تم تسجيل النقدية المحصولة لهذه الوردية من قبل",
            )
        raise
    db.refresh(audit)
    db.refresh(shift)

    return SettleShiftResult(
        shift_id=shift.id,
        expected_closing_cash=expected,
        actual_closing_cash=counted,
        variance=variance,
        correction_transaction_id=correction_id,
        is_settled=abs(variance) <= Decimal("0.01"),
        settlement_audit=_settlement_audit_read(audit),
        approval_status="pending",
    )


@router.post("/{shift_id}/settlement/approve", response_model=ApproveSettlementResult)
def approve_cash_settlement(
    shift_id: int,
    payload: ApproveSettlementPayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashbox_approver),
):
    shift = db.query(PosShift).filter(PosShift.id == shift_id).with_for_update().first()
    if not shift:
        raise HTTPException(status_code=404, detail="الوردية غير موجودة")
    if shift.status != "closed":
        raise HTTPException(status_code=400, detail="لا يمكن اعتماد تسوية وردية لم تُغلق بعد")
    if shift.actual_closing_cash is None:
        raise HTTPException(status_code=400, detail="لا يمكن اعتماد تسوية قبل تسجيل النقدية المحصولة")
    _ensure_settlement_month_open(db, shift, "اعتماد تسوية الوردية")

    # Only an approval from the CURRENT settle cycle blocks re-approval:
    # a reopen + re-settle starts a fresh cycle (see current_cycle_audits).
    from app.services.cash_settlement_service import current_cycle_audits

    cycle_audits = (
        db.query(CashSettlementAudit)
        .filter(CashSettlementAudit.shift_id == shift.id)
        .order_by(CashSettlementAudit.created_at, CashSettlementAudit.id)
        .with_for_update()
        .all()
    )
    _, existing, _ = current_cycle_audits(cycle_audits)
    if existing is not None:
        raise HTTPException(status_code=409, detail="تم اعتماد تسوية هذه الوردية من قبل")

    expected = shift.expected_closing_cash or Decimal("0")
    actual = shift.actual_closing_cash
    variance = expected - actual
    review_note = str(payload.review_note or "").strip() or None
    # Separation of duties: whoever counted the drawer cannot approve it.
    # Owners/admins may self-approve only with an explanatory review note;
    # everyone else is refused outright.
    settled_audit = (
        db.query(CashSettlementAudit)
        .filter(
            CashSettlementAudit.shift_id == shift.id,
            CashSettlementAudit.action == "settled",
        )
        .order_by(CashSettlementAudit.created_at.desc(), CashSettlementAudit.id.desc())
        .first()
    )
    if settled_audit is not None and settled_audit.created_by_user_id == current_user.id:
        if normalize_role(current_user.role) not in ("owner", "admin"):
            raise HTTPException(
                status_code=403,
                detail="لا يمكنك اعتماد تسوية سجّلتها بنفسك — يجب أن يعتمدها شخص آخر",
            )
        if not review_note:
            raise HTTPException(
                status_code=400,
                detail="اعتماد المالك لتسويته الخاصة يتطلب ملاحظة مراجعة",
            )
    if abs(variance) > Decimal("0.01") and not review_note:
        raise HTTPException(status_code=400, detail="اذكر سبب اعتماد تسوية الوردية بها فارق")

    shift.manager_reviewed_by_user_id = current_user.id
    shift.manager_review_note = review_note
    audit = CashSettlementAudit(
        shift_id=shift.id,
        action="approved",
        expected_closing_cash=expected,
        actual_closing_cash=actual,
        variance=variance,
        note=review_note,
        created_by_user_id=current_user.id,
    )
    db.add(audit)
    db.flush()
    log_activity(
        db,
        user_id=current_user.id,
        action="cash_settlement_approved",
        entity_type="pos_shift",
        entity_id=str(shift.id),
        description=f"اعتماد تسوية وردية #{shift.id}: الفارق {variance}",
        commit=False,
    )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        persisted = (
            db.query(CashSettlementAudit.id)
            .filter(
                CashSettlementAudit.shift_id == shift.id,
                CashSettlementAudit.action == "approved",
            )
            .first()
        )
        if persisted is not None:
            raise HTTPException(status_code=409, detail="تم اعتماد تسوية هذه الوردية من قبل")
        raise
    db.refresh(audit)
    return ApproveSettlementResult(
        shift_id=shift.id,
        approval_audit=_settlement_audit_read(audit),
    )


@router.post("/{shift_id}/settlement/reopen", response_model=ReopenSettlementResult)
def reopen_cash_settlement(
    shift_id: int,
    payload: ReopenSettlementPayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("owner", "admin")),
):
    """Reopen a counted shift (owner/admin only): voids the booked
    correction, clears the count and appends a reopened audit event so a
    re-settle starts a fresh approval cycle. The settled audit stays as
    history (see cash_settlement_service.reopen_shift_settlement)."""
    reason = str(payload.reason or "").strip()
    if not reason:
        raise HTTPException(status_code=400, detail="اذكر سبب إعادة فتح التسوية")

    shift = db.query(PosShift).filter(PosShift.id == shift_id).with_for_update().first()
    if not shift:
        raise HTTPException(status_code=404, detail="الوردية غير موجودة")
    if shift.status != "closed":
        raise HTTPException(status_code=400, detail="لا يمكن إعادة فتح تسوية وردية لم تُغلق بعد")
    if shift.actual_closing_cash is None:
        raise HTTPException(status_code=400, detail="هذه الوردية غير مسوّاة أصلاً")
    _ensure_settlement_month_open(db, shift, "إعادة فتح تسوية الوردية")

    from app.services.cash_settlement_service import reopen_shift_settlement

    audit = reopen_shift_settlement(db, shift=shift, actor=current_user, reason=reason)
    db.commit()
    db.refresh(audit)
    return ReopenSettlementResult(
        shift_id=shift.id,
        approval_status="not_counted",
        reopen_audit=_settlement_audit_read(audit),
    )


@router.get("/cash-settlement/export.xlsx")
def export_cash_settlement_xlsx(
    date_str: Optional[str] = None,
    db: Session = Depends(get_consistent_read_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    """Server XLSX for one salon day: summary sheet totals + one detail row
    per shift, built from the same assembly as the JSON endpoint."""
    from io import BytesIO

    from openpyxl import Workbook

    settlement = get_cash_settlement(date_str=date_str, db=db, current_user=current_user)
    summary = settlement.summary

    workbook = Workbook()
    summary_sheet = workbook.active
    summary_sheet.title = "ملخص"
    for label, value in (
        ("المتوقع (كل الورديات)", float(summary.total_expected)),
        ("المتوقع (الورديات المعدودة)", float(summary.total_expected_counted)),
        ("المحصود", float(summary.total_actual)),
        ("الفارق", float(summary.total_variance)),
        ("عدد الورديات", summary.shift_count),
        ("مسوّاة", summary.settled_count),
        ("نقص", summary.shortage_count),
        ("فائض", summary.overage_count),
        ("معتمدة", summary.approved_count),
        ("بانتظار الاعتماد", summary.pending_approval_count),
    ):
        summary_sheet.append([label, value])

    detail_sheet = workbook.create_sheet("التفاصيل")
    detail_sheet.append(["#", "الكاشير", "المتوقع", "المحصود", "الفارق", "الحالة"])
    for shift in settlement.shifts:
        cashier = ""
        if shift.user:
            cashier = shift.user.full_name or shift.user.username or ""
        detail_sheet.append(
            [
                shift.id,
                cashier,
                float(shift.expected_closing_cash or 0),
                float(shift.actual_closing_cash) if shift.actual_closing_cash is not None else "",
                float(shift.variance) if shift.variance is not None else "",
                shift.approval_status,
            ]
        )

    buffer = BytesIO()
    workbook.save(buffer)
    return Response(
        content=buffer.getvalue(),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": f'attachment; filename="cash-settlement-{settlement.date}.xlsx"'
        },
    )


@router.get("", response_model=list[PosShiftRead])
def list_shifts(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner)
):
    query = db.query(PosShift).options(joinedload(PosShift.user))
    # Supervisory roles audit/reprint any shift; a cashier sees their own only.
    if normalize_role(current_user.role) not in {"owner", "manager", "admin", "accountant"}:
        query = query.filter(PosShift.user_id == current_user.id)
    return query.order_by(PosShift.id.desc()).all()


@router.get("/total-balance")
def get_total_cash_balance(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner)
):
    """Returns the total expected cash balance in the shop drawer.

    Opening float plus net cash movement: cash sales minus cash expenses and
    cash refunds. Summing only `cash_sales` (the old behaviour) ignored the
    expenses paid out of the drawer and the refunds that left it, so the POS
    header showed more cash than the shift would ever reconcile.
    """
    # Sum up all currently open shifts
    open_shifts = db.query(PosShift).filter(PosShift.status == "open").all()

    # The shared window arithmetic already nets expenses and refunds and adds
    # the opening float -- the exact figure close_shift stamps.
    now_utc = utc_now_naive()
    total_balance = Decimal("0.00")
    for s in open_shifts:
        totals = shift_window_totals(
            db,
            user_id=s.user_id,
            start=coerce_naive(s.opened_at) or now_utc,
            end=now_utc,
            opening_cash=s.opening_cash,
            shift_id=s.id,
        )
        total_balance += totals["expected_closing_cash"]

    # Return as float to ensure JSON compatibility
    return {"total_balance": float(total_balance)}

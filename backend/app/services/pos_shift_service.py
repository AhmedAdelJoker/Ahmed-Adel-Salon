from datetime import datetime, timedelta
from decimal import Decimal
from sqlalchemy import and_, case, func, or_
from sqlalchemy.orm import Session, joinedload, selectinload
from app.models.pos_shift import PosShift
from app.models.invoice import Invoice
from app.models.invoice_item import InvoiceItem
from app.models.invoice_payment import InvoicePayment
from app.models.cash_transaction import CashTransaction
from app.models.expense import Expense
from app.models.business_settings import BusinessSettings
from app.models.user import User
from app.core.clock import as_utc_naive, salon_now, utc_now_naive, utc_to_salon_naive
from app.core.working_hours import current_window
from app.services.activity_log_service import log_activity
from app.services.notification_service import create_notification
from app.services.financial_policy import get_financial_policy

CASH_SETTLED_STATUSES = ("approved", "recorded")

DEFAULT_AUTO_LOCK_HOURS = 24
DEFAULT_AUTO_CLOSE_ENABLED = True

# Cash leaving the drawer as a customer refund. The invoice's payment rows stay
# as the historical tender (the customer did hand over the full amount), so the
# refund is only visible in the cash ledger; the expected drawer must subtract
# it or every approved partial return reads as a phantom shortage.
REFUND_CASH_TYPES = ("invoice_return",)

# Instrument spellings that mean "card" in the payment rows. The till sends
# the short names; older rows may carry the settlement names.
CARD_PAYMENT_METHODS = {"card", "bank_card"}


def classify_sales(
    total: Decimal | int | str,
    invoice_method: str | None,
    payments: list[tuple[str | None, Decimal | int | str]],
) -> tuple[Decimal, Decimal, Decimal]:
    """Split one invoice into (cash, card, other).

    The cash figure is what the drawer must physically contain, so the
    per-instrument payment rows are authoritative when they exist. The old
    implementation only looked at ``invoice.payment_method``: a split sale
    (500 cash + 300 card) contributed 0 to ``cash_sales`` and made the shift
    close on a phantom 500 shortage. Invoices that predate payment rows (or
    were seeded by a test/report import) still fall back to the invoice-level
    method, so historical totals do not move.
    """
    amount = Decimal(str(total or 0))
    cash = card = other = Decimal("0")
    has_payments = False
    for method, value in payments:
        has_payments = True
        payment_amount = Decimal(str(value or 0))
        normalized = str(method or "").strip().lower()
        if normalized == "cash":
            cash += payment_amount
        elif normalized in CARD_PAYMENT_METHODS:
            card += payment_amount
        else:
            other += payment_amount

    if not has_payments:
        normalized = str(invoice_method or "").strip().lower()
        if normalized == "cash":
            cash = amount
        elif normalized in CARD_PAYMENT_METHODS:
            card = amount
        else:
            other = amount
    return cash, card, other


def _refund_cash_conditions(
    lower: datetime,
    upper: datetime,
    shift_id: int | None,
    user_id: int,
) -> list:
    """Filters for cash refunds that physically left the drawer in a window.

    Same attribution rule as invoices/expenses: the shift link wins, and rows
    that predate it (NULL link) fall back to creator + window. Only the `cash`
    instrument touches the drawer -- a card refund moves bank money.
    """
    conditions = [
        CashTransaction.type.in_(REFUND_CASH_TYPES),
        CashTransaction.direction == "out",
        CashTransaction.payment_method == "cash",
        CashTransaction.is_voided.is_not(True),
        CashTransaction.transaction_date >= lower,
        CashTransaction.transaction_date <= upper,
    ]
    if shift_id is not None:
        conditions.append(
            or_(
                CashTransaction.shift_id == shift_id,
                and_(
                    CashTransaction.shift_id.is_(None),
                    CashTransaction.created_by_user_id == user_id,
                ),
            )
        )
    else:
        conditions.append(CashTransaction.created_by_user_id == user_id)
    return conditions



def is_within_working_hours(db: Session) -> bool:
    settings = db.query(BusinessSettings).first()
    if not settings or not settings.working_hours:
        return True # Default to open if no settings

    now = salon_now()
    return current_window(settings.working_hours, now) is not None


def next_closing_moment(db: Session):
    """Absolute moment the currently running window closes, or ``None``."""
    settings = db.query(BusinessSettings).first()
    if not settings or not settings.working_hours:
        return None
    now = salon_now()
    window = current_window(settings.working_hours, now)
    if window is None:
        return None
    return window[2]


def _grace_period(settings: BusinessSettings) -> int:
    """Minutes after shop close before auto-close fires. Default 30; `0`
    disables the wait. Only `None`/unset falls back to 30 (not `0`)."""
    raw = getattr(settings, "shift_auto_close_grace_period", 30)
    try:
        if raw is None or raw == "":
            raw = 30
        return max(int(raw), 0)
    except (TypeError, ValueError):
        return 30


def _auto_lock_hours(db: Session) -> float:
    """Safety-net age limit for open shifts, in hours (0 disables it)."""
    rules = get_financial_policy(db)
    try:
        return max(
            0.0,
            float(
                rules.get("autoLockShiftHours", DEFAULT_AUTO_LOCK_HOURS) or 0
            ),
        )
    except (TypeError, ValueError):
        return float(DEFAULT_AUTO_LOCK_HOURS)


def _auto_close_enabled(db: Session) -> bool:
    """Master switch. Typed strictly like the financial-rules payload so a
    stale hand-edited runtime file still reads as a real boolean."""
    rules = get_financial_policy(db)
    value = rules.get("enableAutoShiftClose", DEFAULT_AUTO_CLOSE_ENABLED)
    if isinstance(value, str):
        value = value.strip().lower() not in ("", "false", "0", "no", "off")
    return bool(value)


def shift_window_totals(
    db: Session,
    *,
    user_id: int,
    start: datetime,
    end: datetime,
    opening_cash: Decimal | None = None,
    shift_id: int | None = None,
) -> dict:
    """The one implementation of the shift money arithmetic.

    Every figure the POS shows or stamps is derived here: the live tiles, the
    close arithmetic, the archived reprint and the auto-closer. Those were
    four separate copies of the same sums, and four copies are four chances
    for the drawer to disagree with the receipt — a window or an expense
    filter changed in one place and not in the others, and the shift closed
    on a number the cashier never saw.

    The window carries a 1s tolerance at both ends. SQLite stores server-side
    CURRENT_TIMESTAMP without microseconds while bound datetimes carry
    ".000000", so an invoice created in the same wall-clock second as the
    shift opened (or closed) would otherwise string-compare as outside the
    window and silently drop out of the totals.

    When ``shift_id`` is passed (the Phase-1+ link landed), the shift's own
    attribution wins. Invoices that predate the link carry ``shift_id = NULL``
    and fall back to the same (user, window) pairing, so historical shifts keep
    reconciling exactly as they did before the link existed.
    """
    lower = start - timedelta(seconds=1)
    upper = end + timedelta(seconds=1)

    invoice_conditions = [
        Invoice.created_at >= lower,
        Invoice.created_at <= upper,
        Invoice.is_draft == False,  # noqa: E712  (SQLAlchemy needs the literal)
        # A voided invoice is money the salon never took. Stamping it into a
        # shift's totals would make the drawer disagree with the ledger.
        Invoice.is_voided == False,  # noqa: E712
    ]
    if shift_id is not None:
        invoice_conditions.append(
            or_(
                Invoice.shift_id == shift_id,
                and_(
                    Invoice.shift_id.is_(None),
                    Invoice.created_by_user_id == user_id,
                ),
            )
        )
    else:
        invoice_conditions.append(Invoice.created_by_user_id == user_id)

    invoices = (
        db.query(Invoice)
        .options(selectinload(Invoice.payments))
        .filter(*invoice_conditions)
        .all()
    )
    expense_conditions = [
        Expense.created_at >= lower,
        Expense.created_at <= upper,
        Expense.status.in_(CASH_SETTLED_STATUSES),
    ]
    if shift_id is not None:
        expense_conditions.append(
            or_(
                Expense.shift_id == shift_id,
                and_(
                    Expense.shift_id.is_(None),
                    Expense.created_by_user_id == user_id,
                ),
            )
        )
    else:
        expense_conditions.append(Expense.created_by_user_id == user_id)

    expenses = (
        db.query(Expense)
        .filter(*expense_conditions)
        .all()
    )

    cash_refunds = Decimal(
        str(
            db.query(func.coalesce(func.sum(CashTransaction.amount), 0))
            .filter(*_refund_cash_conditions(lower, upper, shift_id, user_id))
            .scalar()
            or 0
        )
    )

    total_sales = Decimal("0")
    cash_sales = Decimal("0")
    card_sales = Decimal("0")
    split_sales = Decimal("0")
    discount_total = Decimal("0")
    for inv in invoices:
        amount = Decimal(str(inv.total_amount or 0))
        total_sales += amount
        discount_total += Decimal(str(inv.discount_amount or 0))
        cash, card, other = classify_sales(
            amount,
            inv.payment_method,
            [(p.payment_method, p.amount) for p in (inv.payments or [])],
        )
        cash_sales += cash
        card_sales += card
        split_sales += other

    invoice_ids = [inv.id for inv in invoices]
    service_count = 0
    product_count = 0
    if invoice_ids:
        items = db.query(InvoiceItem).filter(InvoiceItem.invoice_id.in_(invoice_ids)).all()
        for item in items:
            if item.service_id:
                service_count += item.quantity or 1
            elif item.product_id:
                product_count += item.quantity or 1

    total_expenses = sum(
        (Decimal(str(expense.amount or 0)) for expense in expenses), Decimal("0")
    )
    cash_expenses = sum(
        (
            Decimal(str(expense.amount or 0))
            for expense in expenses
            if str(expense.payment_method or "cash").lower() == "cash"
        ),
        Decimal("0"),
    )
    expected_closing_cash = (
        Decimal(str(opening_cash or 0)) + cash_sales - cash_expenses - cash_refunds
    )

    return {
        "invoices": invoices,
        "expenses": expenses,
        "total_sales": total_sales,
        "cash_sales": cash_sales,
        "card_sales": card_sales,
        "split_sales": split_sales,
        "discount_total": discount_total,
        "invoice_count": len(invoices),
        "service_count": service_count,
        "product_count": product_count,
        "total_expenses": total_expenses,
        "cash_expenses": cash_expenses,
        "cash_refunds": cash_refunds,
        "expected_closing_cash": expected_closing_cash,
    }


def shift_window_totals_batch(db: Session, windows: list[dict]) -> list[dict]:
    """`shift_window_totals` for many windows in three grouped queries.

    The single-window version loads every invoice/expense object in the
    window (plus their items). The daily summary needs totals for each open
    (or midnight-spanning) shift of the day, so calling it per shift was
    3 queries × shifts. Here the candidate rows are fetched ONCE over the
    union window as plain columns, item quantities arrive pre-aggregated
    per invoice, and each window is then matched in Python with exactly the
    attribution rule `shift_window_totals` uses (shift link wins, NULL-link
    rows fall back to creator+window). Scalar results are identical; the
    ORM object lists are not returned (callers that need them keep the
    single-window version).

    Each window: {"user_id", "start", "end", "shift_id" (optional),
    "opening_cash" (optional)}; results align by index.
    """
    if not windows:
        return []

    prepared = []
    for window in windows:
        prepared.append(
            {
                **window,
                "lower": window["start"] - timedelta(seconds=1),
                "upper": window["end"] + timedelta(seconds=1),
            }
        )
    union_lower = min(w["lower"] for w in prepared)
    union_upper = max(w["upper"] for w in prepared)
    shift_ids = {w["shift_id"] for w in prepared if w.get("shift_id") is not None}
    user_ids = {w["user_id"] for w in prepared}

    invoice_candidate_conditions = []
    if shift_ids:
        invoice_candidate_conditions.append(Invoice.shift_id.in_(shift_ids))
    invoice_candidate_conditions.append(
        and_(
            Invoice.shift_id.is_(None),
            Invoice.created_by_user_id.in_(user_ids),
        )
    )
    invoice_rows = (
        db.query(
            Invoice.id,
            Invoice.total_amount,
            Invoice.discount_amount,
            Invoice.payment_method,
            Invoice.shift_id,
            Invoice.created_by_user_id,
            Invoice.created_at,
        )
        .filter(
            Invoice.created_at >= union_lower,
            Invoice.created_at <= union_upper,
            Invoice.is_draft == False,  # noqa: E712
            Invoice.is_voided == False,  # noqa: E712
            or_(*invoice_candidate_conditions),
        )
        .all()
    )

    qty_or_one = case(
        (
            and_(
                InvoiceItem.quantity.isnot(None),
                InvoiceItem.quantity != 0,
            ),
            InvoiceItem.quantity,
        ),
        else_=1,
    )
    items_by_invoice: dict[int, tuple] = {}
    payments_by_invoice: dict[int, list[tuple[str | None, Decimal]]] = {}
    if invoice_rows:
        invoice_ids = [row.id for row in invoice_rows]
        item_rows = (
            db.query(
                InvoiceItem.invoice_id,
                func.sum(
                    case(
                        (
                            and_(
                                InvoiceItem.service_id.isnot(None),
                                InvoiceItem.service_id != 0,
                            ),
                            qty_or_one,
                        ),
                        else_=0,
                    )
                ).label("service_qty"),
                func.sum(
                    case(
                        (
                            and_(
                                or_(
                                    InvoiceItem.service_id.is_(None),
                                    InvoiceItem.service_id == 0,
                                ),
                                InvoiceItem.product_id.isnot(None),
                                InvoiceItem.product_id != 0,
                            ),
                            qty_or_one,
                        ),
                        else_=0,
                    )
                ).label("product_qty"),
            )
            .filter(InvoiceItem.invoice_id.in_(invoice_ids))
            .group_by(InvoiceItem.invoice_id)
            .all()
        )
        items_by_invoice = {
            row.invoice_id: (row.service_qty or 0, row.product_qty or 0)
            for row in item_rows
        }
        # Same money rule as the single-window version: the instrument rows
        # decide how much of an invoice was cash, so a split sale's cash half
        # lands in the drawer instead of being lost as "split".
        payment_rows = (
            db.query(
                InvoicePayment.invoice_id,
                InvoicePayment.payment_method,
                InvoicePayment.amount,
            )
            .filter(InvoicePayment.invoice_id.in_(invoice_ids))
            .all()
        )
        for payment in payment_rows:
            payments_by_invoice.setdefault(payment.invoice_id, []).append(
                (payment.payment_method, payment.amount)
            )

    expense_candidate_conditions = []
    if shift_ids:
        expense_candidate_conditions.append(Expense.shift_id.in_(shift_ids))
    expense_candidate_conditions.append(
        and_(
            Expense.shift_id.is_(None),
            Expense.created_by_user_id.in_(user_ids),
        )
    )
    expense_rows = (
        db.query(
            Expense.amount,
            Expense.payment_method,
            Expense.shift_id,
            Expense.created_by_user_id,
            Expense.created_at,
        )
        .filter(
            Expense.created_at >= union_lower,
            Expense.created_at <= union_upper,
            Expense.status.in_(CASH_SETTLED_STATUSES),
            or_(*expense_candidate_conditions),
        )
        .all()
    )

    refund_candidate_conditions = []
    if shift_ids:
        refund_candidate_conditions.append(CashTransaction.shift_id.in_(shift_ids))
    refund_candidate_conditions.append(
        and_(
            CashTransaction.shift_id.is_(None),
            CashTransaction.created_by_user_id.in_(user_ids),
        )
    )
    refund_rows = (
        db.query(
            CashTransaction.amount,
            CashTransaction.shift_id,
            CashTransaction.created_by_user_id,
            CashTransaction.transaction_date,
        )
        .filter(
            CashTransaction.type.in_(REFUND_CASH_TYPES),
            CashTransaction.direction == "out",
            CashTransaction.payment_method == "cash",
            CashTransaction.is_voided.is_not(True),
            CashTransaction.transaction_date >= union_lower,
            CashTransaction.transaction_date <= union_upper,
            or_(*refund_candidate_conditions),
        )
        .all()
    )

    def _belongs(row_shift_id, row_creator_id, window) -> bool:
        if window.get("shift_id") is not None:
            return row_shift_id == window["shift_id"] or (
                row_shift_id is None and row_creator_id == window["user_id"]
            )
        return row_creator_id == window["user_id"]

    results = []
    for window in prepared:
        total_sales = Decimal("0")
        cash_sales = Decimal("0")
        card_sales = Decimal("0")
        split_sales = Decimal("0")
        discount_total = Decimal("0")
        invoice_count = 0
        service_count = 0
        product_count = 0
        for row in invoice_rows:
            created = as_utc_naive(row.created_at) if row.created_at else None
            if created is None or not (window["lower"] <= created <= window["upper"]):
                continue
            if not _belongs(row.shift_id, row.created_by_user_id, window):
                continue
            amount = Decimal(str(row.total_amount or 0))
            total_sales += amount
            discount_total += Decimal(str(row.discount_amount or 0))
            invoice_count += 1
            cash, card, other = classify_sales(
                amount,
                row.payment_method,
                payments_by_invoice.get(row.id, []),
            )
            cash_sales += cash
            card_sales += card
            split_sales += other
            svc_qty, prod_qty = items_by_invoice.get(row.id, (0, 0))
            service_count += svc_qty
            product_count += prod_qty

        total_expenses = Decimal("0")
        cash_expenses = Decimal("0")
        for row in expense_rows:
            created = as_utc_naive(row.created_at) if row.created_at else None
            if created is None or not (window["lower"] <= created <= window["upper"]):
                continue
            if not _belongs(row.shift_id, row.created_by_user_id, window):
                continue
            amount = Decimal(str(row.amount or 0))
            total_expenses += amount
            if str(row.payment_method or "cash").lower() == "cash":
                cash_expenses += amount

        cash_refunds = Decimal("0")
        for row in refund_rows:
            moved = as_utc_naive(row.transaction_date) if row.transaction_date else None
            if moved is None or not (window["lower"] <= moved <= window["upper"]):
                continue
            if not _belongs(row.shift_id, row.created_by_user_id, window):
                continue
            cash_refunds += Decimal(str(row.amount or 0))

        results.append(
            {
                "total_sales": total_sales,
                "cash_sales": cash_sales,
                "card_sales": card_sales,
                "split_sales": split_sales,
                "discount_total": discount_total,
                "invoice_count": invoice_count,
                "service_count": service_count,
                "product_count": product_count,
                "total_expenses": total_expenses,
                "cash_expenses": cash_expenses,
                "cash_refunds": cash_refunds,
                "expected_closing_cash": (
                    Decimal(str(window.get("opening_cash") or 0))
                    + cash_sales
                    - cash_expenses
                    - cash_refunds
                ),
            }
        )
    return results


def _shift_totals(db: Session, shift: PosShift, closed_at: datetime) -> dict:
    """Sales/cash for a shift, bounded by the shift's own window.

    The previous implementation filtered only on ``created_at >= opened_at`` with
    no upper bound, so invoices raised after the auto-close silently fell outside
    every shift report. Bounding both ends is what makes the money reconcile.
    """
    opened_at = as_utc_naive(shift.opened_at) if shift.opened_at else None
    upper = (as_utc_naive(closed_at) if closed_at else None) or opened_at

    totals = shift_window_totals(
        db,
        user_id=shift.user_id,
        start=opened_at,
        end=upper,
        opening_cash=shift.opening_cash,
        shift_id=shift.id,
    )
    return {**totals, "opened_at": opened_at, "closed_at": upper}


def recompute_shift_totals(db: Session, shift: PosShift) -> dict:
    """Re-derive a closed shift's figures from its bounded window."""
    # A closed shift missing closed_at is a data repair case; "now" is the only
    # sane bound, and it must be the same clock the stamps hold.
    totals = _shift_totals(db, shift, (as_utc_naive(shift.closed_at) if shift.closed_at else None) or utc_now_naive())
    shift.total_sales = totals["total_sales"]
    shift.invoice_count = totals["invoice_count"]
    shift.discount_total = totals["discount_total"]
    # `shift_window_totals` already folded opening cash, expenses and cash
    # refunds into this figure; rebuilding it here from parts is how the
    # refund term would get lost again.
    shift.expected_closing_cash = totals["expected_closing_cash"]
    return totals


def auto_close_expired_shifts(db: Session):
    """
    Closes all open POS shifts once the salon's closing time plus the configured
    grace period has passed.

    A shift younger than the grace period is never touched, so opening a shift a
    minute before closing does not get slammed shut underneath the cashier.

    Additionally, ``financial_rules.autoLockShiftHours`` acts as a safety net:
    any open shift older than that many hours is closed even mid-window or when
    working hours are not configured at all (0 disables the net entirely).

    ## One clock per question

    Two clocks are involved and mixing them is a money bug, so each is used for
    exactly one thing:

    * ``salon_now()`` answers wall-clock questions — is the shop inside its
      working hours, has the grace period passed. Never written to a column.
    * ``utc_now_naive()`` is the clock of stored timestamps (``opened_at`` comes
      from SQLite's ``CURRENT_TIMESTAMP``, invoices are UTC). It stamps
      ``closed_at`` and bounds the invoice window.

    ``closed_at`` used to be written with the salon clock while ``opened_at``
    was UTC, so a closed shift's window sat three hours off the invoices it was
    supposed to contain: the reprint could pull in sales raised hours after the
    close. Shift *ages* were already measured in UTC (subtracting the salon
    wall from a fresh stamp would claim a barely-opened shift was three hours
    old and slam it shut) — the stamping was the half that leaked.
    """
    settings = db.query(BusinessSettings).first()
    if not _auto_close_enabled(db):
        return 0
    grace = _grace_period(settings)
    now = salon_now()
    now_utc = utc_now_naive()
    lock_hours = _auto_lock_hours(db)

    hours_known = bool(settings and settings.working_hours)
    if not hours_known and lock_hours <= 0:
        return 0

    window = current_window(settings.working_hours, now) if hours_known else None
    in_active_window = bool(
        hours_known
        and window is not None
        and now <= (window[2] + timedelta(minutes=grace))
    )

    open_shifts = (
        db.query(PosShift)
        .options(joinedload(PosShift.user))
        .filter(PosShift.status == "open")
        .all()
    )
    if not open_shifts:
        return 0

    managers = db.query(User).filter(User.role.in_(["manager", "owner"])).all()
    closed_count = 0
    currency = getattr(settings, "currency", None) or "ج.م"

    def _close_shift(shift: PosShift, reason_note: str, reason_code: str) -> None:
        nonlocal closed_count
        totals = _shift_totals(db, shift, now_utc)
        operator = shift.user.full_name if shift.user else "غير معروف"

        shift.status = "closed"
        shift.closed_at = now_utc
        shift.close_reason = reason_code
        shift.closed_by_user_id = None
        shift.total_sales = totals["total_sales"]
        shift.invoice_count = totals["invoice_count"]
        shift.discount_total = totals["discount_total"]
        # One arithmetic source: the totals already account for opening cash,
        # cash expenses and cash refunds.
        shift.expected_closing_cash = totals["expected_closing_cash"]
        # No person counted this drawer. Leaving the actual amount null keeps
        # the shift awaiting a real settlement instead of fabricating a count.
        shift.actual_closing_cash = None
        # The note is read by a human, so it carries the salon's wall clock
        # even though the column it accompanies holds UTC.
        shift.closing_note = (
            f"{reason_note} (حتى {utc_to_salon_naive(totals['closed_at']).strftime('%Y-%m-%d %H:%M')})"
        )

        log_activity(
            db,
            user_id=None,
            action="AUTO_CLOSE_SHIFT",
            entity_type="PosShift",
            entity_id=str(shift.id),
            description=(
                f"تم إغلاق وردية {operator} تلقائياً — "
                f"{totals['invoice_count']} فاتورة بإجمالي {totals['total_sales']} {currency}"
            ),
            commit=False,
        )

        for mgr in managers:
            create_notification(
                db,
                user_id=mgr.id,
                title="إغلاق تلقائي للوردية",
                message=(
                    f"تم إغلاق وردية {operator} تلقائياً. "
                    f"إجمالي المبيعات: {totals['total_sales']} {currency} "
                    f"({totals['invoice_count']} فاتورة)."
                ),
                commit=False,
            )

        closed_count += 1

    end_of_hours_note = "إغلاق تلقائي بواسطة النظام لنهاية ساعات العمل"
    safety_note = (
        "إغلاق تلقائي احترازي لتجاوز الوردية مدة القفل المسموحة "
        f"({lock_hours:g} ساعة)"
    )

    for shift in open_shifts:
        opened_at_utc = as_utc_naive(shift.opened_at) if shift.opened_at else None
        if opened_at_utc is None:
            continue

        age_minutes = (now_utc - opened_at_utc).total_seconds() / 60.0
        over_aged = lock_hours > 0 and age_minutes >= lock_hours * 60

        if in_active_window and not over_aged:
            continue
        if not over_aged and age_minutes < grace:
            continue

        _close_shift(shift, safety_note if over_aged else end_of_hours_note, "auto_lock" if over_aged else "end_of_hours")

    if closed_count:
        db.commit()
    return closed_count

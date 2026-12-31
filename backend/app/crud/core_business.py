import json
import uuid
from decimal import Decimal, InvalidOperation
from datetime import date, datetime, time, timedelta
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from sqlalchemy import func, text
from app.models.cash_transaction import CashTransaction
from app.models.cashbox_account import CashboxAccount
from app.models.pos_shift import PosShift
from app.models.invoice import Invoice
from app.models.expense import Expense
from app.models.audit_log_core import AuditLog
from app.core.clock import salon_day_bounds_utc, salon_now, utc_now_naive, salon_timezone
from app.core.locking import supports_row_lock
from app.core.pos import normalize_payment_instrument
from app.services.cashbox_reconciliation_service import record_movement_aggregate


def safe_json(value):
    if value is None:
        return None
    try:
        return json.dumps(value, ensure_ascii=False, default=str)
    except Exception:
        return None


def generate_cash_transaction_no():
    return f"CASH-{salon_now().strftime('%y%m%d')}-{uuid.uuid4().hex[:6].upper()}"


def _get_business_settings_row(db: Session, *, commit: bool = True):
    """The canonical settings singleton (id=1), created on first use."""
    from app.models.business_settings import BusinessSettings

    row = db.query(BusinessSettings).filter(BusinessSettings.id == 1).first()
    if row is None:
        row = BusinessSettings(id=1, salon_name="SalonPro", currency="EGP")
        db.add(row)
        if commit:
            db.commit()
        else:
            db.flush()
        db.refresh(row)
    return row


def get_shop_settings(db: Session, *, commit: bool = True):
    """Legacy accessor kept for existing callers.

    Shop settings used to live on a mirrored `shop_settings` row; since
    shopsingle20261 they live on the canonical `business_settings` row, so
    this simply returns that row (it carries every legacy field plus the
    canonical ones). New code should query BusinessSettings directly.
    """
    return _get_business_settings_row(db, commit=commit)


# Legacy shop-settings field names -> canonical business_settings columns,
# for the shared identity fields. Legacy-only fields (currency_symbol,
# default_language/direction, receipt_width, discount_enabled,
# allow_negative_cash, max_upload_size_mb, commercial_register, tax_enabled)
# exist under the same names on the canonical row.
_SHOP_TO_BUSINESS_FIELDS = {
    "shop_name": "salon_name",
    "phone": "shop_phone",
    "whatsapp": "shop_whatsapp",
    "email": "business_email",
    "tax_number": "tax_id",
    "invoice_footer": "receipt_footer",
    "currency_code": "currency",
}


def update_shop_settings(db: Session, payload: dict):
    """Apply a legacy /shop-settings write to the canonical row.

    Bumps the canonical version exactly like the old mirror write did, so
    optimistic-locking readers in the owner UI see the change as a new
    version instead of silently overwriting it.
    """
    row = _get_business_settings_row(db, commit=False)
    for key, value in payload.items():
        if value is None:
            continue
        canonical_key = _SHOP_TO_BUSINESS_FIELDS.get(key, key)
        if not hasattr(row, canonical_key):
            continue
        if canonical_key == "tax_rate":
            value = Decimal(str(value))
        setattr(row, canonical_key, value)
    if "tax_rate" in payload and payload["tax_rate"] is not None and "tax_enabled" not in payload:
        row.tax_enabled = 1 if Decimal(str(payload["tax_rate"])) > 0 else 0
    if hasattr(row, "salon_name") and not getattr(row, "salon_name", None):
        row.salon_name = "SalonPro"
    if hasattr(row, "currency") and not getattr(row, "currency", None):
        row.currency = "EGP"
    row.version = int(getattr(row, "version", 1) or 1) + 1
    db.add(row)
    db.commit()
    db.refresh(row)
    return row

def get_cash_balance(db: Session, payment_method: str | None = None):
    """Total balance. If payment_method == 'cash' -> cash vault only, 'non_cash' -> digital vault."""
    q_in = db.query(func.coalesce(func.sum(CashTransaction.amount), 0)).filter(
        CashTransaction.direction == "in",
        CashTransaction.is_voided == 0
    )
    q_out = db.query(func.coalesce(func.sum(CashTransaction.amount), 0)).filter(
        CashTransaction.direction == "out",
        CashTransaction.is_voided == 0
    )
    if payment_method == "cash":
        q_in = q_in.filter(CashTransaction.payment_method == "cash")
        q_out = q_out.filter(CashTransaction.payment_method == "cash")
    elif payment_method == "non_cash":
        q_in = q_in.filter(CashTransaction.payment_method != "cash")
        q_out = q_out.filter(CashTransaction.payment_method != "cash")
    elif payment_method and payment_method != "all":
        q_in = q_in.filter(CashTransaction.payment_method == payment_method)
        q_out = q_out.filter(CashTransaction.payment_method == payment_method)

    total_in = q_in.scalar() or 0
    total_out = q_out.scalar() or 0
    # Decimal end-to-end on the money path: returning float here forced
    # every caller to cast back (and drift cents on large ledgers).
    return Decimal(str(total_in)) - Decimal(str(total_out))


def _exact_method_ledger_sum(db: Session, payment_method: str) -> Decimal:
    """Ledger net for one exact payment_method vault (voided rows excluded)."""
    total_in = (
        db.query(func.coalesce(func.sum(CashTransaction.amount), 0))
        .filter(
            CashTransaction.direction == "in",
            CashTransaction.is_voided == 0,
            CashTransaction.payment_method == payment_method,
        )
        .scalar()
        or 0
    )
    total_out = (
        db.query(func.coalesce(func.sum(CashTransaction.amount), 0))
        .filter(
            CashTransaction.direction == "out",
            CashTransaction.is_voided == 0,
            CashTransaction.payment_method == payment_method,
        )
        .scalar()
        or 0
    )
    return (Decimal(str(total_in)) - Decimal(str(total_out))).quantize(Decimal("0.01"))


def lock_cashbox_account(db: Session, payment_method: str | None) -> CashboxAccount:
    """Return the vault account row locked for this transaction.

    The account row is the serialisation point for every cash movement:
    on engines with row locks the SELECT ... FOR UPDATE holds the vault
    until commit, so two concurrent withdrawals can no longer both read
    the same pre-balance. First use of a vault seeds its cached balance
    from the ledger sum inside a savepoint, so a losing seed race just
    re-reads the winner's row instead of aborting the caller's writes.
    """
    method = payment_method or "cash"

    def _locked_query():
        q = db.query(CashboxAccount).filter(CashboxAccount.payment_method == method)
        if supports_row_lock(db):
            q = q.with_for_update()
        return q.first()

    account = _locked_query()
    if account is not None:
        return account

    seeded = _exact_method_ledger_sum(db, method)
    candidate = CashboxAccount(payment_method=method, balance=seeded)
    try:
        with db.begin_nested():
            db.add(candidate)
            db.flush()
        return candidate
    except IntegrityError:
        # A concurrent transaction seeded the same vault first; its row
        # is the truth (the savepoint rollback undid only our insert).
        return _locked_query()


def apply_cashbox_delta(
    db: Session,
    payment_method: str | None,
    direction: str,
    amount: Decimal,
) -> Decimal:
    """Apply a signed movement to a locked vault; return the new balance.

    No overdraft policy here — callers that must refuse an overdraft
    (create_cash_transaction) check the candidate balance first. This is
    the only writer of cashbox_accounts.balance besides seeding.
    """
    amt = Decimal(str(amount)).quantize(Decimal("0.01"))
    account = lock_cashbox_account(db, payment_method)
    current = Decimal(str(account.balance or 0)).quantize(Decimal("0.01"))
    new_balance = current + amt if direction == "in" else current - amt
    account.balance = new_balance
    account.updated_at = utc_now_naive()
    db.flush()
    return new_balance


def reverse_cashbox_delta(db: Session, transaction: CashTransaction) -> Decimal:
    """Undo a voided movement's effect on its vault's cached balance."""
    amt = Decimal(str(transaction.amount or 0)).quantize(Decimal("0.01"))
    if amt <= 0:
        return Decimal("0.00")
    opposite = "out" if transaction.direction == "in" else "in"
    return apply_cashbox_delta(db, transaction.payment_method or "cash", opposite, amt)


def list_cash_transactions(db: Session, limit: int = 50):
    return (
        db.query(CashTransaction)
        .order_by(CashTransaction.transaction_date.desc(), CashTransaction.id.desc())
        .limit(limit)
        .all()
    )




def find_existing_cash_transaction(
    db: Session,
    *,
    reference_type: str | None,
    reference_id: int | None,
    transaction_type: str,
    reference_no: str | None = None,
):
    if not reference_type or reference_id is None or not transaction_type:
        return None

    query = db.query(CashTransaction).filter(
        CashTransaction.reference_type == reference_type,
        CashTransaction.reference_id == reference_id,
        CashTransaction.type == transaction_type,
        CashTransaction.is_voided == 0,
    )
    if reference_no is not None:
        query = query.filter(CashTransaction.reference_no == reference_no)
    return query.order_by(CashTransaction.id.desc()).first()

def create_cash_transaction(
    db: Session,
    *,
    direction: str,
    amount: Decimal | int | float | str,
    transaction_type: str,
    payment_method: str = "cash",
    notes: str | None = None,
    user_id: int | None = None,
    reference_type: str | None = None,
    reference_id: int | None = None,
    reference_no: str | None = None,
    customer_id: int | None = None,
    employee_id: int | None = None,
    shift_id: int | None = None,
    commit: bool = True,
    prevent_duplicate: bool = True,
    idempotency_key: str | None = None,
    recipient_name: str | None = None,
):
    # Phase 0 idempotency: a retried submit (double-click / network retry /
    # the request actually landed but the response was lost) must return
    # the original movement, never book a second one. Keyed per creator,
    # like invoices (uq on (created_by_user_id, idempotency_key)).
    if idempotency_key and user_id is not None:
        replay = (
            db.query(CashTransaction)
            .filter(
                CashTransaction.created_by_user_id == user_id,
                CashTransaction.idempotency_key == idempotency_key,
            )
            .order_by(CashTransaction.id.desc())
            .first()
        )
        if replay is not None:
            replay._idempotent_replay = True
            return replay

    if prevent_duplicate:
        existing_transaction = find_existing_cash_transaction(
            db,
            reference_type=reference_type,
            reference_id=reference_id,
            transaction_type=transaction_type,
            reference_no=reference_no,
        )
        if existing_transaction is not None:
            if existing_transaction.shift_id is None:
                if reference_type == "pos_shift" and reference_id is not None:
                    existing_transaction.shift_id = reference_id
                elif reference_type == "invoice" and reference_id is not None:
                    existing_transaction.shift_id = db.query(Invoice.shift_id).filter(Invoice.id == reference_id).scalar()
                elif reference_type == "expense" and reference_id is not None:
                    existing_transaction.shift_id = db.query(Expense.shift_id).filter(Expense.id == reference_id).scalar()
                if existing_transaction.shift_id is not None and not commit:
                    db.flush()
                elif existing_transaction.shift_id is not None:
                    db.commit()
            return existing_transaction

    try:
        amount = Decimal(str(amount)).quantize(Decimal("0.01"))
    except (InvalidOperation, ValueError, TypeError):
        raise ValueError("قيمة حركة الخزنة غير صالحة")
    if amount <= 0:
        raise ValueError("قيمة حركة الخزنة يجب أن تكون أكبر من صفر")

    if direction not in ("in", "out"):
        raise ValueError("اتجاه حركة الخزنة غير صحيح")

    # The row is persisted as `payment_method or "cash"`, so the balance it is
    # measured against must be scoped to that same vault. A merged balance let a
    # cash withdrawal pass while the drawer was empty but a digital wallet held
    # money, and it wrote a `balance_after` that corresponded to no single
    # vault -- disagreeing with the cash/non-cash split shown beside it.
    #
    # Phase 0: the balance now comes from the locked vault account row
    # (cashbox_accounts), not a fresh ledger SUM — so the check below and
    # the write are serialised per vault. Two concurrent withdrawals can
    # no longer both pass against the same pre-balance.
    # Phase 1: one stored vocabulary (the DB CHECK enforces it) — every
    # writer funnels through here, so normalise case/space once instead
    # of trusting each caller ('WALLET' vs 'wallet' split the vault).
    if str(payment_method or "").strip().lower() == "non_cash":
        # 'non_cash' is a read-side aggregate (every non-cash vault), not
        # a vault of its own — booking into it would corrupt both the
        # cached balance and the per-method split.
        raise ValueError("طريقة دفع غير مدعومة لحركة خزنة جديدة")
    try:
        resolved_method = normalize_payment_instrument(payment_method).value
    except ValueError:
        raise ValueError("طريقة دفع غير مدعومة لحركة خزنة جديدة") from None
    vault = lock_cashbox_account(db, resolved_method)
    current_balance = Decimal(str(vault.balance or 0)).quantize(Decimal("0.01"))
    balance_after = current_balance + amount if direction == "in" else current_balance - amount

    # Enforce allow_negative_cash setting: block overdraft if disabled
    # (current_balance is now the available amount OF THAT METHOD).
    if direction == "out" and balance_after < 0:
        settings = get_shop_settings(db, commit=False)
        if int(getattr(settings, "allow_negative_cash", 0) or 0) != 1:
            raise ValueError(f"الرصيد غير كافي. المتاح: {current_balance:.2f} ج.م — فعّل السماح بالسحب على المكشوف من الإعدادات")

    vault.balance = balance_after
    vault.updated_at = utc_now_naive()
    db.flush()

    if shift_id is None:
        if reference_type == "pos_shift" and reference_id is not None:
            shift_id = reference_id
        elif reference_type == "invoice" and reference_id is not None:
            shift_id = db.query(Invoice.shift_id).filter(Invoice.id == reference_id).scalar()
        elif reference_type == "expense" and reference_id is not None:
            shift_id = db.query(Expense.shift_id).filter(Expense.id == reference_id).scalar()
        if shift_id is None:
            shift_id = db.query(PosShift.id).filter(PosShift.status == "open").scalar()

    row = CashTransaction(
        transaction_no=generate_cash_transaction_no(),
        type=transaction_type,
        direction=direction,
        amount=amount,
        balance_after=balance_after,
        payment_method=resolved_method,
        notes=notes,
        user_id=user_id,
        created_by_user_id=user_id,
        shift_id=shift_id,
        reference_type=reference_type,
        reference_id=reference_id,
        reference_no=reference_no,
        customer_id=customer_id,
        employee_id=employee_id,
        idempotency_key=idempotency_key,
        recipient_name=recipient_name,
    )

<<<<<<< Updated upstream
    db.add(row)
    # Daily aggregates ride the same transaction: a rolled-back movement
    # never leaves a phantom bucket behind.
    record_movement_aggregate(db, row, sign=1)
=======
    def _replay_row() -> "CashTransaction | None":
        """The winner's row for this idempotency key, if it is already visible."""
        if not (idempotency_key and user_id is not None):
            return None
        query = (
            db.query(CashTransaction)
            .filter(
                CashTransaction.created_by_user_id == user_id,
                CashTransaction.idempotency_key == idempotency_key,
            )
            .order_by(CashTransaction.id.desc())
        )
        # A locking read bypasses MySQL's REPEATABLE READ snapshot, which
        # would otherwise hide the winner's row (committed after our
        # transaction's first read). Harmless on PostgreSQL's READ COMMITTED.
        if supports_row_lock(db):
            query = query.with_for_update()
        replay = query.first()
        if replay is not None:
            replay._idempotent_replay = True
        return replay

    # Vault balance, movement row and daily aggregate are one atomic unit
    # inside a SAVEPOINT: when the insert loses a same-key race at flush time
    # in a caller-owned transaction (commit=False, e.g. the cashbox endpoint),
    # rolling back to the savepoint also undoes the balance change and the
    # aggregate, so the vault never counts a movement that was never written
    # - and the loser answers with the winner's row instead of a 500.
    #
    # SQLite is excluded: pysqlite's legacy transaction handling COMMITS the
    # transaction when a SAVEPOINT that opened it is RELEASEd (verified against
    # this repo's venv), which would book the movement before the caller's own
    # commit. SQLite is single-writer serialized anyway, so it keeps the plain
    # flush path.
    if supports_row_lock(db):
        try:
            with db.begin_nested():
                vault.balance = balance_after
                vault.updated_at = utc_now_naive()
                db.add(row)
                # Daily aggregates ride the same transaction: a rolled-back
                # movement never leaves a phantom bucket behind.
                record_movement_aggregate(db, row, sign=1)
        except IntegrityError:
            replay = _replay_row()
            if replay is not None:
                return replay
            raise
    else:
        # SQLite loser handling (CBX-001 residual): the same atomic unit and
        # winner-returns-row semantics as the row-lock branch above, but with
        # a layered savepoint. A bare db.begin_nested() is unsafe here:
        # pysqlite's legacy transaction handling COMMITS when a SAVEPOINT that
        # opened the transaction is RELEASEd (verified against this repo's venv:
        # SQLAlchemy 2.0.49 / Python 3.14 / SQLite 3.50.4), which would book the
        # movement before the caller's own commit - and commit=False callers
        # pair the movement with an audit log (cashbox.py), so a premature
        # commit would recreate the "money booked, no trail" bug. The outer
        # savepoint pins the transaction open so the inner RELEASE commits
        # nothing; the caller's eventual COMMIT/ROLLBACK closes both. On the
        # loser path the inner ROLLBACK TO undoes vault + insert + aggregate
        # only, SQLAlchemy restores the ORM state, and the session stays usable
        # for _replay_row().
        db.execute(text("SAVEPOINT cbx_idem_outer"))
        try:
            with db.begin_nested():
                vault.balance = balance_after
                vault.updated_at = utc_now_naive()
                db.add(row)
                # Daily aggregates ride the same transaction: a rolled-back
                # movement never leaves a phantom bucket behind.
                record_movement_aggregate(db, row, sign=1)
                db.flush()
        except IntegrityError:
            replay = _replay_row()
            if replay is not None:
                return replay
            raise
>>>>>>> Stashed changes

    if commit:
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            if idempotency_key and user_id is not None:
                # Lost a same-key race at commit time: the winner's row
                # is the one movement for this intent — return it.
                replay = (
                    db.query(CashTransaction)
                    .filter(
                        CashTransaction.created_by_user_id == user_id,
                        CashTransaction.idempotency_key == idempotency_key,
                    )
                    .order_by(CashTransaction.id.desc())
                    .first()
                )
                if replay is not None:
                    replay._idempotent_replay = True
                    return replay
            raise
        db.refresh(row)
    else:
        db.flush()

    return row


def create_audit_log(
    db: Session,
    *,
    action: str,
    entity_name: str,
    entity_id: str | None = None,
    user_id: int | None = None,
    user_name: str | None = None,
    old_values=None,
    new_values=None,
    ip_address: str | None = None,
    user_agent: str | None = None,
    device_name: str | None = None,
    commit: bool = True,
):
    # Canonical audit sink is `activity_logs` (the table /activity-logs and
    # the settings timeline read). This legacy helper used to write the
    # near-empty `audit_logs` table, so cashbox/adjustment/shop-settings
    # events never appeared in the main audit page. Signature and commit
    # semantics are unchanged; old/new values ride along in the description
    # (same "changes: {...}" convention activity_service uses).
    from app.models.activity_log import ActivityLog

    try:
        entity_id_int = int(entity_id) if entity_id is not None else None
    except (TypeError, ValueError):
        entity_id_int = None

    description_parts: list[str] = []
    if old_values is not None or new_values is not None:
        changes = safe_json({"old": old_values, "new": new_values})
        if changes:
            description_parts.append(f"changes: {changes}"[:1000])
    if entity_id_int is None and entity_id is not None:
        description_parts.append(f"entity: {entity_id}")
    meta_bits = [
        f"ip={ip_address}" if ip_address else None,
        f"ua={user_agent}" if user_agent else None,
        f"device={device_name}" if device_name else None,
    ]
    meta = " | ".join(bit for bit in meta_bits if bit)
    if meta:
        description_parts.append(meta)
    description = " ".join(description_parts) or None

    row = ActivityLog(
        user_id=user_id,
        action=action,
        entity_type=entity_name,
        entity_id=entity_id_int,
        description=description,
    )

    db.add(row)

    if commit:
        db.commit()
        db.refresh(row)
    else:
        db.flush()

    return row


def list_audit_logs(db: Session, limit: int = 50, offset: int = 0):
    """Legacy /audit read path over the canonical activity_logs table.

    Returns AuditLogOut-shaped dicts (entity_name/entity_id as strings,
    old/new recovered from the "changes: {...}" description convention when
    present) so existing consumers keep working while there is exactly one
    audit store.
    """
    from app.models.activity_log import ActivityLog
    from sqlalchemy.orm import joinedload

    total = (
        db.query(ActivityLog)
        .order_by(ActivityLog.created_at.desc(), ActivityLog.id.desc())
        .count()
    )
    rows = (
        db.query(ActivityLog)
        .options(joinedload(ActivityLog.user))
        .order_by(ActivityLog.created_at.desc(), ActivityLog.id.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )
    out = []
    for r in rows:
        old_values = new_values = None
        desc = r.description or ""
        if desc.startswith("changes: "):
            try:
                parsed = json.loads(desc[len("changes: "):])
                old_values = safe_json(parsed.get("old"))
                new_values = safe_json(parsed.get("new"))
            except Exception:
                pass
        out.append(
            {
                "id": r.id,
                "user_id": r.user_id,
                "user_name": (r.user.full_name or r.user.username) if r.user else None,
                "action": r.action,
                "entity_name": r.entity_type,
                "entity_id": str(r.entity_id) if r.entity_id is not None else None,
                "old_values": old_values,
                "new_values": new_values,
                "ip_address": None,
                "user_agent": None,
                "device_name": None,
                "created_at": r.created_at,
            }
        )
    return out, total


def _sum_filtered(
    db: Session,
    direction: str,
    payment_filter: str | None,
    date_str: str | None = None,
    start: str | date | None = None,
    end: str | date | None = None,
    start_dt: datetime | None = None,
    end_dt: datetime | None = None,
):
    q = db.query(func.coalesce(func.sum(CashTransaction.amount), 0)).filter(
        CashTransaction.direction == direction,
        CashTransaction.is_voided == 0,
    )
    if payment_filter == "cash":
        q = q.filter(CashTransaction.payment_method == "cash")
    elif payment_filter == "non_cash":
        q = q.filter(CashTransaction.payment_method != "cash")

    # Prefer explicit UTC datetime bounds (correct for salon-local windows).
    if start_dt is not None:
        q = q.filter(CashTransaction.transaction_date >= start_dt)
    if end_dt is not None:
        q = q.filter(CashTransaction.transaction_date <= end_dt)

    # Legacy date/string inputs: interpret as salon calendar dates and convert to UTC bounds.
    if start_dt is None and end_dt is None:
        if date_str:
            day = datetime.strptime(str(date_str), "%Y-%m-%d").date()
            ds, de = salon_day_bounds_utc(day)
            q = q.filter(CashTransaction.transaction_date >= ds, CashTransaction.transaction_date <= de)
        else:
            if start:
                start_day = start if isinstance(start, date) and not isinstance(start, datetime) else datetime.strptime(str(start), "%Y-%m-%d").date()
                sdt, _ = salon_day_bounds_utc(start_day)
                q = q.filter(CashTransaction.transaction_date >= sdt)
            if end:
                end_day = end if isinstance(end, date) and not isinstance(end, datetime) else datetime.strptime(str(end), "%Y-%m-%d").date()
                _, edt = salon_day_bounds_utc(end_day)
                q = q.filter(CashTransaction.transaction_date <= edt)

    # Phase 1 Decimal end-to-end: the SUM comes back Decimal from the
    # DB; casting to float here forced every caller to drift cents.
    return Decimal(str(q.scalar() or 0)).quantize(Decimal("0.01"))


def _parse_date_arg(value: str | None) -> date | None:
    if not value:
        return None
    try:
        return datetime.strptime(str(value), "%Y-%m-%d").date()
    except Exception:
        try:
            return datetime.fromisoformat(str(value)).date()
        except Exception:
            return None


def _resolve_period_range(period: str | None, from_date: str | None, to_date: str | None):
    """Return salon-local date strings (start, end, label) for the requested period.

    Kept as YYYY-MM-DD strings for API/UI compatibility. Use
    `_resolve_period_bounds_utc` for actual query filtering.
    """
    today = salon_now().date()
    if period == "day":
        s = e = today.isoformat()
        return s, e, "اليوم"
    if period == "week":
        start = today - timedelta(days=today.weekday())
        return start.isoformat(), today.isoformat(), "هذا الأسبوع"
    if period == "month":
        start = today.replace(day=1)
        return start.isoformat(), today.isoformat(), "هذا الشهر"
    if period == "year":
        start = today.replace(month=1, day=1)
        return start.isoformat(), today.isoformat(), "هذه السنة"
    if from_date or to_date:
        s = from_date or "2000-01-01"
        e = to_date or today.isoformat()
        return s, e, "مخصص"
    return None, None, "الكل"


def _resolve_period_bounds_utc(period: str | None, from_date: str | None, to_date: str | None):
    """Salon-local period expressed as UTC datetime bounds for DB filtering.

    Returns: (start_dt, end_dt, label, period_start_str, period_end_str)
    """
    period_start_str, period_end_str, label = _resolve_period_range(period, from_date, to_date)
    if not period_start_str or not period_end_str:
        return None, None, label, None, None

    start_day = _parse_date_arg(period_start_str) or date(2000, 1, 1)
    end_day = _parse_date_arg(period_end_str) or salon_now().date()
    if end_day < start_day:
        start_day, end_day = end_day, start_day
        period_start_str, period_end_str = start_day.isoformat(), end_day.isoformat()

    start_dt, _ = salon_day_bounds_utc(start_day)
    _, end_dt = salon_day_bounds_utc(end_day)
    return start_dt, end_dt, label, start_day.isoformat(), end_day.isoformat()

def get_dashboard_core_summary(db: Session, period: str | None = None, from_date: str | None = None, to_date: str | None = None):
    total_in = db.query(func.coalesce(func.sum(CashTransaction.amount), 0)).filter(
        CashTransaction.direction == "in",
        CashTransaction.is_voided == 0
    ).scalar() or 0

    total_out = db.query(func.coalesce(func.sum(CashTransaction.amount), 0)).filter(
        CashTransaction.direction == "out",
        CashTransaction.is_voided == 0
    ).scalar() or 0

    # Salon-local day boundaries expressed in UTC (correct for stored naive-UTC timestamps).
    today = salon_now().date()
    today_start_dt, today_end_dt = salon_day_bounds_utc(today)

    today_sales = _sum_filtered(db, "in", None, start_dt=today_start_dt, end_dt=today_end_dt)
    today_expenses = _sum_filtered(db, "out", None, start_dt=today_start_dt, end_dt=today_end_dt)

    total_in = Decimal(str(total_in)).quantize(Decimal("0.01"))
    total_out = Decimal(str(total_out)).quantize(Decimal("0.01"))

    # --- Cash vs non-cash (all-time split for balances) ---
    cash_in = _sum_filtered(db, "in", "cash")
    cash_out = _sum_filtered(db, "out", "cash")
    non_cash_in = _sum_filtered(db, "in", "non_cash")
    non_cash_out = _sum_filtered(db, "out", "non_cash")

    cash_today_sales = _sum_filtered(db, "in", "cash", start_dt=today_start_dt, end_dt=today_end_dt)
    cash_today_expenses = _sum_filtered(db, "out", "cash", start_dt=today_start_dt, end_dt=today_end_dt)
    non_cash_today_sales = _sum_filtered(db, "in", "non_cash", start_dt=today_start_dt, end_dt=today_end_dt)
    non_cash_today_expenses = _sum_filtered(db, "out", "non_cash", start_dt=today_start_dt, end_dt=today_end_dt)

    # --- Selected period (salon-local window -> UTC bounds) ---
    period_start_dt, period_end_dt, period_label, period_start, period_end = _resolve_period_bounds_utc(period, from_date, to_date)
    if period_start_dt and period_end_dt:
        period_in = _sum_filtered(db, "in", None, start_dt=period_start_dt, end_dt=period_end_dt)
        period_out = _sum_filtered(db, "out", None, start_dt=period_start_dt, end_dt=period_end_dt)
        period_cash_in = _sum_filtered(db, "in", "cash", start_dt=period_start_dt, end_dt=period_end_dt)
        period_cash_out = _sum_filtered(db, "out", "cash", start_dt=period_start_dt, end_dt=period_end_dt)
        period_non_cash_in = _sum_filtered(db, "in", "non_cash", start_dt=period_start_dt, end_dt=period_end_dt)
        period_non_cash_out = _sum_filtered(db, "out", "non_cash", start_dt=period_start_dt, end_dt=period_end_dt)
    else:
        period_in = total_in
        period_out = total_out
        period_cash_in = cash_in
        period_cash_out = cash_out
        period_non_cash_in = non_cash_in
        period_non_cash_out = non_cash_out
        period_start = None
        period_end = None
        period_label = period_label or "الكل"

    # Breakdown by payment_method for the selected period (inflows only).
    by_method: dict[str, Decimal] = {}
    qm = db.query(CashTransaction.payment_method, func.sum(CashTransaction.amount)).filter(
        CashTransaction.is_voided == 0,
        CashTransaction.direction == "in",
    )
    if period_start_dt and period_end_dt:
        qm = qm.filter(
            CashTransaction.transaction_date >= period_start_dt,
            CashTransaction.transaction_date <= period_end_dt,
        )
    rows = qm.group_by(CashTransaction.payment_method).all()
    for pm, total in rows:
        key = pm or "cash"
        by_method[str(key)] = Decimal(str(total or 0)).quantize(Decimal("0.01"))

    # Approximate live drawer balance for open POS shifts.
    drawer_balance = Decimal("0.00")
    drawer_open_shifts = 0
    try:
        from app.models.pos_shift import PosShift
        from app.models.invoice import Invoice

        open_shifts = db.query(PosShift).filter(PosShift.status == "open").all()
        drawer_open_shifts = len(open_shifts)
        total_opening = sum((Decimal(str(s.opening_cash or 0)) for s in open_shifts), Decimal("0"))
        total_cash_sales = Decimal("0")
        for s in open_shifts:
            shift_start = s.opened_at - timedelta(seconds=1) if s.opened_at else utc_now_naive()
            invoices = db.query(Invoice).filter(
                Invoice.created_at >= shift_start,
                Invoice.created_by_user_id == s.user_id,
                Invoice.is_draft == False,
            ).all()
            for inv in invoices:
                pm = str(inv.payment_method or "").upper()
                if pm == "CASH":
                    total_cash_sales += Decimal(str(inv.total_amount or 0))
                elif pm == "SPLIT":
                    # Split cash portion details are not stored on invoice; approximation only.
                    pass
        drawer_balance = total_opening + total_cash_sales
        if drawer_open_shifts == 0:
            drawer_balance = cash_in - cash_out
    except Exception:
        drawer_balance = cash_in - cash_out

    return {
        "total_in": total_in,
        "total_out": total_out,
        "cash_balance": total_in - total_out,
        "today_sales": today_sales,
        "today_expenses": today_expenses,
        "today_net": today_sales - today_expenses,
        "cash_in": cash_in,
        "cash_out": cash_out,
        "cash_balance_detail": cash_in - cash_out,
        "non_cash_in": non_cash_in,
        "non_cash_out": non_cash_out,
        "non_cash_balance": non_cash_in - non_cash_out,
        "cash_today_sales": cash_today_sales,
        "cash_today_expenses": cash_today_expenses,
        "cash_today_net": cash_today_sales - cash_today_expenses,
        "non_cash_today_sales": non_cash_today_sales,
        "non_cash_today_expenses": non_cash_today_expenses,
        "non_cash_today_net": non_cash_today_sales - non_cash_today_expenses,
        "drawer_balance": Decimal(str(drawer_balance)).quantize(Decimal("0.01")),
        "drawer_open_shifts": int(drawer_open_shifts),
        "by_payment_method": by_method,
        "period_label": period_label,
        "period_start": period_start,
        "period_end": period_end,
        "period_in": period_in,
        "period_out": period_out,
        "period_net": period_in - period_out,
        "period_cash_in": period_cash_in,
        "period_cash_out": period_cash_out,
        "period_cash_net": period_cash_in - period_cash_out,
        "period_non_cash_in": period_non_cash_in,
        "period_non_cash_out": period_non_cash_out,
        "period_non_cash_net": period_non_cash_in - period_non_cash_out,
    }


def void_cash_transactions_by_reference(
    db: Session,
    *,
    reference_type: str,
    reference_id: int,
    reason: str | None = None,
    user_id: int | None = None,
    commit: bool = True,
):
    rows = (
        db.query(CashTransaction)
        .filter(
            CashTransaction.reference_type == reference_type,
            CashTransaction.reference_id == reference_id,
            CashTransaction.is_voided == 0,
        )
        .all()
    )

    for row in rows:
        row.is_voided = 1
        row.void_reason = reason or f"Void {reference_type} #{reference_id}"
        row.voided_at = utc_now_naive()
        row.voided_by = user_id
        row.updated_at = utc_now_naive()
        db.add(row)
        # Phase 0: voided rows drop out of every ledger SUM, so the
        # vault's cached balance must drop the movement too — in the
        # same transaction, or balance_after drifts from the ledger.
        reverse_cashbox_delta(db, row)

    if commit:
        db.commit()
        for row in rows:
            db.refresh(row)
    else:
        db.flush()

    return rows




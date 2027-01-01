"""Ledger CRUD, approvals, bulk decisions, uploads and history.

Routed under /expenses by the package __init__.
"""

from .shared import *  # noqa: F401,F403

import hashlib
from datetime import timezone
from pydantic import BaseModel

# The approvals center sends `manager_note` with every decision. The expense
# endpoints had no body parameter, so a rejection reason was silently dropped
# even though the UI made it mandatory. Bounded like the other queues' notes.
class ExpenseDecisionNote(BaseModel):
    manager_note: str | None = None

# The ledger carries the /expenses prefix itself: its "" routes (list/create)
# cannot be mounted through include_router(prefix=...) — FastAPI rejects an
# empty path there — so this sub-router is defined exactly like the original
# single-file module was.
router = APIRouter(prefix="/expenses", tags=["Expenses"])


@router.get("", response_model=ExpenseListResponse)
def list_expenses(
    response: Response = None,
    q: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    category: Optional[str] = Query(None),
    payment_method: Optional[str] = Query(None),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    start_date: Optional[str] = Query(None),
    end_date: Optional[str] = Query(None),
    status: Optional[str] = Query(None),
    created_by: Optional[int] = Query(None, ge=1),
    limit: int = Query(100, ge=1, le=200),
    skip: int = Query(0, ge=0),
    page: Optional[int] = Query(None, ge=1),
    sort: Optional[str] = Query(None, description="Sort field. '-' prefix for DESC"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    query = db.query(Expense).options(joinedload(Expense.created_by_user))

    # Unified search (q or search)
    term = q or search
    if term:
        like = f"%{term}%"
        query = query.filter(
            (Expense.title.ilike(like)) | (Expense.description.ilike(like)) | (Expense.category.ilike(like))
        )

    if category and category != "all":
        query = query.filter(Expense.category == category)

    if payment_method and payment_method != "all":
        query = query.filter(Expense.payment_method == payment_method)

    if status and status != "all":
        query = query.filter(Expense.status == status)

    if created_by is not None:
        query = query.filter(Expense.created_by_user_id == created_by)

    # Date filters: YYYY-MM-DD means a salon-local day. The filter lives in
    # `financial_summary.expense_scope` so the ledger, the summary, the trend
    # and the reports page all select the same rows: the calendar day first,
    # with a UTC-moment fallback for rows written before `business_date` was
    # backfilled (a NULL must never silently drop a row from the totals).
    query = expense_scope(
        query,
        as_day(date_from or start_date),
        as_day(date_to or end_date),
        status=None if status in (None, "all") else status,
    )

    # Phase 2: optional explicit sort (defaults to expense_date DESC).
    # Allowlist only — an arbitrary attribute name used to 500 the request.
    if sort:
        sort_field = sort.lstrip("-").lower()
        desc = sort.startswith("-")
        column = _SORTABLE_FIELDS.get(sort_field)
        if column is None:
            raise HTTPException(
                status_code=400,
                detail=f"فرز غير مدعوم: {sort_field} — المسموح: {sorted(_SORTABLE_FIELDS)}",
            )
        query = query.order_by(column.desc() if desc else column.asc())
    else:
        query = query.order_by(Expense.business_date.desc(), Expense.id.desc())

    # Pagination: page overrides skip if provided
    eff_skip = skip
    eff_limit = limit
    if page is not None:
        eff_skip = (page - 1) * eff_limit

    # Phase 2: count + amount over the whole filtered set, headers kept for
    # the clients that read them. The body is the unified list envelope
    # ({items,total,total_amount}) — the same shape as /archive — so a
    # consumer never has to peek at headers to paginate.
    total = query.count()
    total_amount = query.with_entities(func.sum(Expense.amount)).scalar() or 0
    if response is not None:
        response.headers["X-Total-Count"] = str(total)
        response.headers["X-Page-Size"] = str(eff_limit)
        if page is not None:
            response.headers["X-Page"] = str(page)
    items = query.offset(eff_skip).limit(eff_limit).all()
    reveal_private = _is_owner_or_admin(current_user)
    return {
        "items": [_serialize_expense(e, reveal_private=reveal_private) for e in items],
        "total": total,
        "total_amount": float(total_amount),
    }


@router.get("/creators")
def list_expense_creators(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    rows = (
        db.query(
            User.id,
            User.full_name,
            User.username,
            User.role,
            func.count(Expense.id).label("expense_count"),
        )
        .join(Expense, Expense.created_by_user_id == User.id)
        .group_by(User.id, User.full_name, User.username, User.role)
        .order_by(User.full_name.asc(), User.username.asc())
        .all()
    )
    return [
        {
            "id": row.id,
            "name": row.full_name or row.username,
            "username": row.username,
            "role": row.role,
            "expense_count": int(row.expense_count),
        }
        for row in rows
    ]


@router.post("", response_model=ExpenseRead, status_code=status.HTTP_201_CREATED)
def create_expense(
    payload: ExpenseCreate,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    # Phase 0 idempotency: a retried submit returns the original expense
    # (201 replay) — its creator, amount and single cash movement are
    # already booked; booking again would double the money out.
    idempotency_key = getattr(payload, "idempotency_key", None)
    if idempotency_key:
        existing = (
            db.query(Expense)
            .options(joinedload(Expense.created_by_user))
            .filter(
                Expense.created_by_user_id == current_user.id,
                Expense.idempotency_key == idempotency_key,
            )
            .order_by(Expense.id.desc())
            .first()
        )
        if existing is not None:
            _assert_create_replay_matches(db, existing, payload)
            return _serialize_expense(existing, reveal_private=_is_owner_or_admin(current_user))

    # recipient_name إجباري للإيجار/المشتريات — compared by canonical label
    # so the catalog codes ("rent"/"purchases") and legacy Arabic spellings
    # are treated identically.
    requiring = {"إيجار", "مشتريات"}
    if expense_label_ar(payload.category) in requiring and not (payload.recipient_name and str(payload.recipient_name).strip()):
        raise HTTPException(status_code=400, detail="اسم المستفيد/المورد مطلوب لفئة الإيجار والمشتريات")
    role = str(current_user.role or "").strip().lower()
    # `business_date` is the calendar day the expense belongs to (reports filter
    # on it). When the caller doesn't send one, it's the salon's today — never
    # the write instant, so a negative-offset timezone can't slip a row into
    # the previous day.
    # Stored instant stays aware UTC (clock.py:66-68); only business_date is
    # normalized to the salon calendar day (aware -> salon tz, naive -> UTC -> salon).
    # Never pass salon_now() (naive Cairo wall) into utc_to_salon_naive — that
    # would add the Cairo offset twice and slip late-evening rows into tomorrow.
    raw_expense_date = payload.expense_date or utc_now()
    business_date = utc_to_salon_naive(raw_expense_date).date()
    ensure_month_open(db, business_date, "إضافة مصروفات إليه")
    approval_enabled = bool(get_financial_policy(db).get("enableExpenseApproval", True))
    # Phase 0 Maker-Checker: at/above SELF_APPROVAL_LIMIT an expense
    # never auto-approves — even when an owner/admin created it. It
    # waits in pending_audit for a different approver (see approve).
    needs_second_approver = approval_enabled and requires_second_approver(payload.amount)
    status_val = (
        "approved"
        if (role in {"owner", "admin"} or not approval_enabled) and not needs_second_approver
        else "pending_audit"
    )
    expense = Expense(
        title=payload.title or f"مصروف {payload.category}",
        amount=payload.amount,
        category=payload.category,
        category_id=resolve_category_id(db, payload.category),
        receipt_text=extract_receipt_text_for_url(
            getattr(payload, "invoice_image_url", None)
        ),
        description=payload.description or "",
        recipient_name=payload.recipient_name,
        payment_method=payload.payment_method or "cash",
        expense_date=raw_expense_date,
        business_date=business_date,
        invoice_image_url=getattr(payload, "invoice_image_url", None),
        reference_type=getattr(payload, "reference_type", None),
        reference_id=getattr(payload, "reference_id", None),
        internal_notes=getattr(payload, "internal_notes", None) if role in {"owner", "admin"} else None,
        status=status_val,
        created_by_user_id=current_user.id,
        idempotency_key=idempotency_key,
    )
    db.add(expense)
    db.flush()

    # P1-4: attach the expense to the active (salon-wide single-open) shift
    # drawer, if one is open. `shift_id` says which drawer it comes out of.
    open_shift = db.query(PosShift).filter(PosShift.status == "open").order_by(PosShift.id.desc()).first()
    expense.shift_id = open_shift.id if open_shift else None

    if status_val == "approved" and expense.amount and float(expense.amount) > 0:
        pm = str(expense.payment_method or "cash").strip().lower()
        try:
            cash_txn = create_cash_transaction(
                db,
                direction="out",
                amount=float(expense.amount),
                transaction_type="expense_payment",
                payment_method=pm or "cash",
                notes=f"مصروف: {expense.title} - {expense.category}",
                user_id=current_user.id,
                reference_type="expense",
                reference_id=expense.id,
                reference_no=f"EXP-{expense.id}",
                commit=False,
            )
            expense.cash_transaction_id = cash_txn.id  # P1-4
        except ValueError as e:
            # The cash box refused (e.g. overdraft when negative cash is
            # disallowed). The expense must not persist without its cash
            # movement — fail the whole request atomically.
            db.rollback()
            raise HTTPException(status_code=400, detail=str(e))

    # Phase 0: the creation audit rides the same transaction as the
    # expense + its cash movement (previously creation wrote no audit
    # row at all). audit_log_atomic flushes, never commits.
    audit_log_atomic(
        db, request, current_user,
        action="expense_created",
        entity_type="expense",
        entity_id=expense.id,
        description={
            "title": expense.title,
            "category": expense.category,
            "amount": float(expense.amount or 0),
            "payment_method": expense.payment_method,
            "status": status_val,
            "cash_transaction_id": expense.cash_transaction_id,
            "idempotency_key": idempotency_key,
            "request_fingerprint": (
                _expense_create_fingerprint(payload) if idempotency_key else None
            ),
        },
    )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        if idempotency_key:
            # Lost a same-key race at commit: the winner's expense (and
            # its single cash movement) is the answer for this intent.
            winner = (
                db.query(Expense)
                .options(joinedload(Expense.created_by_user))
                .filter(
                    Expense.created_by_user_id == current_user.id,
                    Expense.idempotency_key == idempotency_key,
                )
                .order_by(Expense.id.desc())
                .first()
            )
            if winner is not None:
                _assert_create_replay_matches(db, winner, payload)
                return _serialize_expense(winner, reveal_private=_is_owner_or_admin(current_user))
        raise
    expense = db.query(Expense).options(joinedload(Expense.created_by_user)).filter(Expense.id == expense.id).first()
    return _serialize_expense(expense, reveal_private=_is_owner_or_admin(current_user))


@router.post("/bulk-decision")
def bulk_decide_expenses(
    payload: ExpenseBulkDecisionIn,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_admin),
):
    """Approve or reject pending expenses as one reviewed batch.

    Each record still passes through the single-expense decision path, so the
    cash movement, locked-month rule, self-approval limit, claim-before-cash
    guard and atomic audit remain identical. Records that are missing, no
    longer pending, locked, or refused by the cash policy are reported as
    skipped instead of rolling back decisions that already committed.
    """
    requested_ids = list(dict.fromkeys(payload.ids))
    decided_ids: list[int] = []
    skipped: list[dict[str, Any]] = []

    for expense_id in requested_ids:
        expense = db.query(Expense).filter(Expense.id == expense_id).first()
        if expense is None:
            skipped.append({"id": expense_id, "detail": "المصروف غير موجود"})
            continue
        if expense.status != "pending_audit":
            skipped.append({"id": expense_id, "detail": "المصروف ليس معلقًا"})
            continue

        try:
            if payload.action == "approve":
                approve_expense(expense_id, request=request, db=db, current_user=current_user)
            else:
                reject_expense(expense_id, request=request, db=db, current_user=current_user)
        except HTTPException as exc:
            db.rollback()
            skipped.append(
                {
                    "id": expense_id,
                    "detail": exc.detail if isinstance(exc.detail, str) else str(exc.detail),
                }
            )
            continue
        decided_ids.append(expense_id)

    return {
        "action": payload.action,
        "decided_ids": decided_ids,
        "decided_count": len(decided_ids),
        "skipped": skipped,
        "total_requested": len(requested_ids),
    }


@router.post("/{expense_id}/approve", response_model=ExpenseRead)
def approve_expense(
    expense_id: int,
    payload: ExpenseDecisionNote | None = None,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_admin),
):
    note = payload.manager_note.strip() if payload and payload.manager_note else None
    dialect = getattr(getattr(db, "bind", None), "dialect", None)
    dialect_name = getattr(dialect, "name", "")

    query = db.query(Expense).filter(Expense.id == expense_id)
    if dialect_name and dialect_name != "sqlite":
        query = query.with_for_update()
    expense = query.first()
    if not expense:
        raise HTTPException(status_code=404, detail="Expense not found")
    
    was_pending = expense.status == "pending_audit"
    if expense.status not in {"pending_audit", "approved"}:
        raise HTTPException(status_code=400, detail="لا يمكن اعتماد هذه الحالة")
    # A month the owner signed off is frozen: approving an expense inside it
    # would move money *after* the statement was closed, and the month's
    # figures would no longer describe it. The edit-request path already
    # refuses this; the direct approval must refuse it too.
    if _month_is_approved(db, expense.business_date or expense.expense_date or expense.created_at):
        raise HTTPException(status_code=400, detail="الشهر معتمد ولا يمكن اعتماد مصروفات فيه")
    # A settled shift's drawer is already counted: approving its pending
    # expense now would move cash after the count.
    from app.services.cash_settlement_service import shift_is_settled

    if shift_is_settled(db, expense.shift_id):
        raise HTTPException(
            status_code=409,
            detail="المصروف مرتبط بوردية تمت تسوية درجها — لا يمكن اعتماده",
        )
    # Phase 0 Maker-Checker: at/above SELF_APPROVAL_LIMIT the creator
    # cannot also be the approver — a different owner/admin must check
    # it. Below the limit the existing single-approver flow is unchanged.
    if (
        was_pending
        and expense.created_by_user_id == current_user.id
        and requires_second_approver(expense.amount)
    ):
        raise HTTPException(
            status_code=403,
            detail=(
                f"المصروف بقيمة {Decimal(str(expense.amount or 0)):.2f} ج.م "
                f"(حد الاعتماد الذاتي {SELF_APPROVAL_LIMIT:.2f} ج.م) يتطلب اعتماد مستخدم آخر"
            ),
        )
    previous_status = expense.status
    if was_pending:
        # Claim the decision before touching cash. A concurrent approve/reject
        # wins the single pending -> approved transition; the loser cannot
        # create a movement or overwrite the winner's status.
        claimed = (
            db.query(Expense)
            .filter(Expense.id == expense_id, Expense.status == "pending_audit")
            .update({Expense.status: "approved"}, synchronize_session=False)
        )
        if claimed != 1:
            db.rollback()
            raise HTTPException(status_code=409, detail="تمت مراجعة المصروف مسبقًا")

    # Snapshot before the commit: approving an expense is the operation that
    # actually moves money (it writes a `direction="out"` CashTransaction), so
    # it is the financial event most worth tracing back to a user + IP.
    snapshot = {
        "title": expense.title,
        "category": expense.category,
        "amount": float(expense.amount or 0),
        "payment_method": expense.payment_method,
        "previous_status": previous_status,
        "cash_movement_created": False,
    }
    if note:
        snapshot["note"] = note

    if was_pending and expense.amount and float(expense.amount) > 0:
        existing = find_existing_cash_transaction(
            db,
            reference_type="expense",
            reference_id=expense.id,
            transaction_type="expense_payment",
        )
        if existing:
            expense.cash_transaction_id = existing.id  # P1-4
        if not existing:
            pm = str(expense.payment_method or "cash").strip().lower()
            try:
                cash_txn = create_cash_transaction(
                    db,
                    direction="out",
                    amount=float(expense.amount),
                    transaction_type="expense_payment",
                    payment_method=pm or "cash",
                    notes=f"مصروف معتمد: {expense.title} - {expense.category}",
                    user_id=current_user.id,
                    reference_type="expense",
                    reference_id=expense.id,
                    reference_no=f"EXP-{expense.id}",
                    commit=False,
                )
                expense.cash_transaction_id = cash_txn.id  # P1-4
            except ValueError as e:
                # Overdraft policy refused the movement — the approval must
                # not be recorded without its cash-box entry.
                db.rollback()
                raise HTTPException(status_code=400, detail=str(e))
            snapshot["cash_movement_created"] = True

    # Phase 0: the audit rides the approval transaction itself — it
    # previously committed first and audited after with a helper that
    # swallows its own failures, so money could move with no trail.
    audit_log_atomic(
        db, request, current_user,
        action="approve_expense",
        entity_type="expense",
        entity_id=expense_id,
        description=snapshot,
    )
    if was_pending:
        record_approval_event(
            db,
            kind="expenses",
            source_id=expense.id,
            action="approve",
            from_status=previous_status,
            to_status="approved",
            actor_id=current_user.id,
            note=note,
        )
    db.commit()
    db.refresh(expense)
    return _serialize_expense(expense, reveal_private=_is_owner_or_admin(current_user))


@router.post("/{expense_id}/reject", response_model=ExpenseRead)
def reject_expense(
    expense_id: int,
    payload: ExpenseDecisionNote | None = None,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_admin),
):
    note = payload.manager_note.strip() if payload and payload.manager_note else None
    expense = db.query(Expense).filter(Expense.id == expense_id).first()
    if not expense:
        raise HTTPException(status_code=404, detail="Expense not found")

    # Rejecting is the mirror of approving a *pending* expense. Only a
    # pending_audit expense can move to rejected — anything else means the
    # money already moved (or the decision is final elsewhere) and flipping
    # the label here would desync the cash box.
    if expense.status != "pending_audit":
        raise HTTPException(
            status_code=409,
            detail="يمكن رفض المصروف المعلّق فقط — المعتمد لا يمكن رفضه دون معالجة الخزينة",
        )
    ensure_month_open(
        db,
        expense.business_date or expense.expense_date or expense.created_at,
        "رفض مصروفاته",
    )

    # Rejecting blocks a payout, so it is the mirror of approve: both move the
    # expense across the audit boundary and both need a trail.
    snapshot = {
        "title": expense.title,
        "category": expense.category,
        "amount": float(expense.amount or 0),
        "previous_status": expense.status,
    }
    if note:
        snapshot["note"] = note
    claimed = (
        db.query(Expense)
        .filter(Expense.id == expense_id, Expense.status == "pending_audit")
        .update({Expense.status: "rejected"}, synchronize_session=False)
    )
    if claimed != 1:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="يمكن رفض المصروف المعلّق فقط — المعتمد لا يمكن رفضه دون معالجة الخزينة",
        )
    # Phase 0: same atomic audit as approve — the trail commits with
    # the decision, never after it on a best-effort basis.
    audit_log_atomic(
        db, request, current_user,
        action="reject_expense",
        entity_type="expense",
        entity_id=expense_id,
        description=snapshot,
    )
    record_approval_event(
        db,
        kind="expenses",
        source_id=expense.id,
        action="reject",
        from_status=snapshot["previous_status"],
        to_status="rejected",
        actor_id=current_user.id,
        note=note,
    )
    db.commit()
    db.refresh(expense)
    return _serialize_expense(expense, reveal_private=_is_owner_or_admin(current_user))


@router.post("/upload-invoice")
async def upload_invoice_image(
    file: UploadFile = File(...),
    current_user: User = Depends(require_cashier_manager_owner),
):
    """رفع فاتورة مصروف (صورة أو PDF)."""
    # Phase 3: validate MIME/size/filename before processing
    content = await validate_image_or_pdf(file, max_size=10 * 1024 * 1024)
    ext = file.filename.rsplit(".", 1)[-1].lower() if "." in file.filename else "bin"
    safe_name = f"{uuid4().hex}.{ext}"
    upload_dir = get_upload_path("expenses")
    upload_dir.mkdir(parents=True, exist_ok=True)
    save_path = upload_dir / safe_name
    save_path.write_bytes(content)
    return {"url": f"/uploads/expenses/{safe_name}"}


@router.get("/receipts/{filename}")
def download_expense_receipt(
    filename: str,
    current_user: User = Depends(require_cashier_manager_owner),
):
    if not re.fullmatch(r"[A-Za-z0-9_-]+\.(?:pdf|png|jpe?g|webp|gif)", filename, re.IGNORECASE):
        raise HTTPException(status_code=404, detail="ملف الفاتورة غير موجود")

    upload_root = get_upload_path("expenses").resolve()
    target = (upload_root / filename).resolve(strict=False)
    assert_safe_destination(upload_root, target)
    if not target.is_file():
        raise HTTPException(status_code=404, detail="ملف الفاتورة غير موجود")

    media_types = {
        ".pdf": "application/pdf",
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".webp": "image/webp",
        ".gif": "image/gif",
    }
    return FileResponse(
        target,
        media_type=media_types[target.suffix.lower()],
        filename=filename,
        content_disposition_type="inline",
    )


@router.get("/{expense_id}/history")
def get_expense_history(
    expense_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    """Everything that happened to one expense, in one read.

    The ledger row only carries the final state. This endpoint returns the
    approval requests (with their reviewer chain) plus the audit events
    (direct owner edits, approvals, rejections) so the details panel can show
    a complete, reviewable timeline. Owner-only fields are stripped for every
    other role at the serialization boundary.
    """
    expense = db.query(Expense).filter(Expense.id == expense_id).first()
    if expense is None:
        raise HTTPException(status_code=404, detail="المصروف غير موجود")
    reveal_private = _is_owner_or_admin(current_user)

    requests = (
        db.query(ExpenseEditRequest)
        .options(
            joinedload(ExpenseEditRequest.requested_by),
            joinedload(ExpenseEditRequest.manager_reviewed_by),
            joinedload(ExpenseEditRequest.approved_by),
        )
        .filter(ExpenseEditRequest.expense_id == expense_id)
        .order_by(ExpenseEditRequest.id.desc())
        .all()
    )
    request_ids = [row.id for row in requests]

    conditions = [
        and_(ActivityLog.entity_type == "expense", ActivityLog.entity_id == expense_id)
    ]
    if request_ids:
        conditions.append(
            and_(
                ActivityLog.entity_type == "expense_edit_request",
                ActivityLog.entity_id.in_(request_ids),
            )
        )
    logs = (
        db.query(ActivityLog)
        .options(joinedload(ActivityLog.user))
        .filter(or_(*conditions))
        .order_by(ActivityLog.id.desc())
        .limit(200)
        .all()
    )

    def person_name(person) -> str | None:
        if person is None:
            return None
        return person.full_name or person.username

    request_rows = []
    for row in requests:
        old_values = dict(row.old_values or {})
        requested_values = dict(row.requested_values or {})
        if not reveal_private:
            old_values.pop("internal_notes", None)
            requested_values.pop("internal_notes", None)
        request_rows.append(
            {
                "id": row.id,
                "status": row.status,
                "reason": row.reason,
                "notes": row.notes,
                "old_values": old_values,
                "requested_values": requested_values,
                "requested_by_name": person_name(row.requested_by),
                "requested_by_role": row.requested_by_role_snapshot
                or (row.requested_by.role if row.requested_by else None),
                "created_at": row.created_at,
                "manager_reviewed_by_name": person_name(row.manager_reviewed_by),
                "manager_reviewed_at": row.manager_reviewed_at,
                "manager_decision_note": row.manager_decision_note,
                "approved_by_name": person_name(row.approved_by),
                "reviewed_at": row.reviewed_at,
                "decision_note": row.decision_note,
            }
        )

    events = []
    for row in logs:
        details = _parse_audit_description(row.description)
        if not reveal_private:
            details = _strip_private_fields(details)
        actor = row.user
        events.append(
            {
                "id": f"log-{row.id}",
                "action": row.action,
                "entity_type": row.entity_type,
                "entity_id": row.entity_id,
                "actor_name": person_name(actor),
                "actor_role": actor.role if actor is not None else None,
                "at": row.created_at,
                "details": details,
            }
        )

    return {
        "expense_id": expense_id,
        "month_locked": _month_is_approved(
            db, expense.business_date or expense.expense_date or expense.created_at
        ),
        "requests": request_rows,
        "events": events,
    }


def _parse_audit_description(description: str | None) -> Any:
    """Audit rows hold JSON plus an `[ip=… | ua=…]` suffix; recover the JSON."""
    if not description:
        return None
    raw = str(description)
    marker = raw.rfind(" [")
    if marker != -1 and raw.rstrip().endswith("]"):
        raw = raw[:marker]
    try:
        return json.loads(raw)
    except (TypeError, ValueError):
        return raw


def _canonical_instant(value: datetime | None) -> str | None:
    """UTC-naive ISO of an instant; aware values are normalized to UTC."""
    if value is None:
        return None
    if value.tzinfo is not None:
        return value.astimezone(timezone.utc).replace(tzinfo=None).isoformat()
    return value.isoformat()


def _expense_create_fingerprint(payload: ExpenseCreate) -> str:
    """Stable fingerprint of the create intent for key-bound replay safety."""
    canonical = {
        "title": (payload.title or "").strip(),
        "amount": str(Decimal(str(payload.amount)).quantize(Decimal("0.01"))),
        "category": (payload.category or "").strip(),
        "description": (payload.description or "").strip(),
        "recipient_name": (payload.recipient_name or "").strip(),
        "payment_method": (payload.payment_method or "cash").strip().lower(),
        "expense_date": _canonical_instant(payload.expense_date),
        "invoice_image_url": (getattr(payload, "invoice_image_url", None) or "").strip(),
        "reference_type": (getattr(payload, "reference_type", None) or "").strip(),
        "reference_id": getattr(payload, "reference_id", None),
        "internal_notes": (getattr(payload, "internal_notes", None) or "").strip(),
    }
    return hashlib.sha256(
        json.dumps(canonical, sort_keys=True, ensure_ascii=False, default=str).encode("utf-8")
    ).hexdigest()


def _assert_create_replay_matches(db: Session, winner: Expense, payload: ExpenseCreate) -> None:
    """Refuse to replay a create key when the request intent differs.

    Legacy `expense_created` audits without `request_fingerprint` still replay
    (backward compatible with rows written before this guard).
    """
    audit = (
        db.query(ActivityLog)
        .filter_by(action="expense_created", entity_type="expense", entity_id=winner.id)
        .order_by(ActivityLog.id.desc())
        .first()
    )
    if audit is None:
        return
    details = _parse_audit_description(audit.description)
    previous = details.get("request_fingerprint") if isinstance(details, dict) else None
    if previous and previous != _expense_create_fingerprint(payload):
        raise HTTPException(status_code=409, detail="مفتاح عدم التكرار مستخدم بطلب مختلف")


def _expense_update_fingerprint(values: dict[str, Any], reason: str) -> str:
    """Stable fingerprint of the normalized edit intent + trimmed reason."""
    canonical = json.dumps(
        {"values": values, "reason": reason.strip()},
        sort_keys=True,
        ensure_ascii=False,
        default=str,
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _find_expense_update_audit(
    db: Session,
    *,
    user_id: int,
    expense_id: int,
    idempotency_key: str,
) -> dict[str, Any] | None:
    """Find the completed `expense_owner_updated` audit for this key."""
    rows = (
        db.query(ActivityLog)
        .filter(
            ActivityLog.user_id == user_id,
            ActivityLog.action == "expense_owner_updated",
            ActivityLog.entity_type == "expense",
            ActivityLog.entity_id == expense_id,
        )
        .order_by(ActivityLog.id.desc())
        .all()
    )
    for row in rows:
        details = _parse_audit_description(row.description)
        if isinstance(details, dict) and details.get("idempotency_key") == idempotency_key:
            return details
    return None


def _strip_private_fields(value: Any) -> Any:
    """Drop owner-only fields from nested before/after snapshots."""
    if isinstance(value, dict):
        return {
            key: _strip_private_fields(item)
            for key, item in value.items()
            if key != "internal_notes"
        }
    if isinstance(value, list):
        return [_strip_private_fields(item) for item in value]
    return value


@router.put("/{expense_id}", response_model=ExpenseRead)
def update_expense(
    expense_id: int,
    payload: ExpenseOwnerUpdate,
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_admin),
):
    """Owner/admin edits apply directly with a mandatory before/after audit."""
    query = db.query(Expense).filter(Expense.id == expense_id)
    if getattr(getattr(db, "bind", None), "dialect", None) and db.bind.dialect.name != "sqlite":
        query = query.with_for_update()
    expense = query.first()
    if expense is None:
        raise HTTPException(status_code=404, detail="المصروف غير موجود")

    # Idempotent edit: the atomic `expense_owner_updated` audit row is the
    # completed-response store, scoped to (actor, expense) — never reuse
    # Expense.idempotency_key, whose unique constraint belongs to create.
    # This check precedes ensure_month_open so a retry of an already committed
    # edit still replays even if the month was sealed afterwards.
    update_key = (getattr(payload, "idempotency_key", None) or "").strip() or None
    if update_key:
        previous = _find_expense_update_audit(
            db,
            user_id=current_user.id,
            expense_id=expense.id,
            idempotency_key=update_key,
        )
        if previous is not None:
            replay_values = normalize_expense_values(
                payload.model_dump(exclude={"reason", "idempotency_key"}, exclude_unset=True),
                expense,
                allow_private=True,
            )
            if previous.get("request_fingerprint") != _expense_update_fingerprint(
                replay_values, payload.reason
            ):
                raise HTTPException(
                    status_code=409,
                    detail="مفتاح عدم التكرار مستخدم بطلب مختلف",
                )
            return _serialize_expense(expense, reveal_private=True)

    source_day = expense.business_date or expense.expense_date or expense.created_at
    ensure_month_open(db, source_day, "تعديل مصروفاته")
    pending = (
        db.query(ExpenseEditRequest)
        .filter(
            ExpenseEditRequest.expense_id == expense.id,
            ExpenseEditRequest.status.in_(OPEN_EDIT_STATUSES),
        )
        .first()
    )
    if pending is not None:
        raise HTTPException(status_code=409, detail="يوجد طلب تعديل قيد المراجعة لهذا المصروف")

    values = normalize_expense_values(
        payload.model_dump(exclude={"reason", "idempotency_key"}, exclude_unset=True),
        expense,
        allow_private=True,
    )
    destination_day = (
        parse_expense_date(values["expense_date"])
        if "expense_date" in values
        else source_day
    )
    ensure_month_open(db, destination_day, "نقل مصروف إليه")
    description = apply_expense_values(
        db,
        expense,
        values,
        actor=current_user,
        notes_prefix="مصروف (تعديل مباشر من المالك)",
    )
    audit_log_atomic(
        db,
        request,
        current_user,
        action="expense_owner_updated",
        entity_type="expense",
        entity_id=expense.id,
        description={
            "reason": payload.reason.strip(),
            "idempotency_key": update_key,
            "request_fingerprint": (
                _expense_update_fingerprint(values, payload.reason)
                if update_key
                else None
            ),
            **description,
        },
    )
    db.commit()
    db.refresh(expense)
    return _serialize_expense(expense, reveal_private=True)


@router.delete("/{expense_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_expense(
    expense_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    """Hard delete of a financial record — permanently disabled.

    Raising 403 is the whole point of keeping this route: it returns a clear
    "not allowed" instead of a 404 from a removed path, so the UI can explain
    the policy instead of looking broken.

    No audit_log call here — the operation cannot happen. The financial events
    on this router that DO move money (`approve_expense`, which writes a
    `direction="out"` CashTransaction) are the audited ones.
    """
    raise HTTPException(
        status_code=403, 
        detail="حذف السجلات المالية غير مسموح به لضمان نزاهة البيانات"
    )

from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.orm import Session, joinedload

from app.api.deps import require_cashier_manager_owner, require_discount_approver
from app.db.session import get_db
from app.models.discount_approval_request import DiscountApprovalRequest
from app.models.invoice import Invoice
from app.models.notification import Notification
from app.models.user import User
from app.schemas.discount_approval import (
    DiscountApprovalDecision,
    DiscountApprovalRequestCreate,
)
from app.services.activity_service import log_activity
from app.services.approval_events import record_approval_event
from app.core.clock import utc_now_naive, utc_to_salon_naive
from app.services.expense_governance import month_is_approved

router = APIRouter(prefix="/discount-approvals", tags=["Discount Approvals"])


def _serialize_request(row: DiscountApprovalRequest):
    # Relationships are eager-loaded by the list query; a row fetched alone
    # still lazy-loads on the same session instead of issuing manual queries.
    requester = row.requested_by_user
    approver = row.approved_by_user
    invoice = row.invoice
    return {
        "id": row.id,
        "invoice_id": row.invoice_id,
        "requested_by_user_id": row.requested_by_user_id,
        "requested_discount_amount": float(row.requested_discount_amount or 0),
        "reason": row.reason,
        "status": row.status,
        "decision_note": row.decision_note,
        "approved_by_user_id": row.approved_by_user_id,
        "approved_at": row.approved_at,
        "created_at": row.created_at,
        "invoice_no": invoice.invoice_no if invoice else None,
        "requested_by_name": requester.full_name or requester.username if requester else None,
        "approved_by_name": approver.full_name or approver.username if approver else None,
    }


@router.get("")
def list_discount_approvals(
    response: Response,
    status_filter: str | None = Query(None, alias="status"),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    query = (
        db.query(DiscountApprovalRequest)
        .options(
            joinedload(DiscountApprovalRequest.invoice),
            joinedload(DiscountApprovalRequest.requested_by_user),
            joinedload(DiscountApprovalRequest.approved_by_user),
        )
        .order_by(DiscountApprovalRequest.id.desc())
    )
    if status_filter:
        query = query.filter(DiscountApprovalRequest.status == status_filter)
    if current_user.role == "cashier":
        query = query.filter(DiscountApprovalRequest.requested_by_user_id == current_user.id)
    response.headers["X-Total-Count"] = str(query.count())
    return [_serialize_request(row) for row in query.offset(skip).limit(limit).all()]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_discount_request(
    payload: DiscountApprovalRequestCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    invoice = db.query(Invoice).filter(Invoice.id == payload.invoice_id).first()
    if not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found")

    pending = (
        db.query(DiscountApprovalRequest)
        .filter(
            DiscountApprovalRequest.invoice_id == payload.invoice_id,
            DiscountApprovalRequest.status == "pending",
        )
        .first()
    )
    if pending:
        raise HTTPException(status_code=400, detail="There is already a pending request for this invoice")

    row = DiscountApprovalRequest(
        invoice_id=payload.invoice_id,
        requested_by_user_id=current_user.id,
        requested_discount_amount=payload.requested_discount_amount,
        reason=payload.reason,
        status="pending",
    )
    db.add(row)
    recipients = db.query(User).filter(User.role.in_(["manager", "owner"])).all()
    for recipient in recipients:
        db.add(
            Notification(
                user_id=recipient.id,
                user_role=recipient.role,
                title="Discount approval needed",
                message=f"Invoice {invoice.invoice_no} needs manager approval for a discount",
            )
        )
    log_activity(
        db,
        user_id=current_user.id,
        action="discount_request_created",
        entity_type="discount_approval_request",
        entity_id=None,
        description=f"Requested discount {payload.requested_discount_amount} for invoice {invoice.invoice_no}",
    )
    db.commit()
    db.refresh(row)
    return _serialize_request(row)


@router.post("/{request_id}/approve")
def approve_discount_request(
    request_id: int,
    payload: DiscountApprovalDecision,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_discount_approver),
):
    row = db.query(DiscountApprovalRequest).filter(DiscountApprovalRequest.id == request_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Discount request not found")
    if row.status != "pending":
        raise HTTPException(status_code=400, detail="Discount request is not pending")
    # Same separation the adjustment flows enforce: whoever asked for the
    # discount cannot grant it. Without this a manager could create a
    # request (the cashier-manager gate admits managers) and approve it alone.
    if row.requested_by_user_id == current_user.id:
        raise HTTPException(status_code=403, detail="لا يمكنك اعتماد طلب أنشأته بنفسك")

    invoice = db.query(Invoice).filter(Invoice.id == row.invoice_id).first()
    if not invoice:
        raise HTTPException(status_code=404, detail="Invoice not found")

    # A settled drawer's invoices are frozen (see cash settlement service).
    from app.services.cash_settlement_service import invoice_shift_is_settled

    if invoice_shift_is_settled(db, invoice):
        raise HTTPException(
            status_code=409,
            detail="الفاتورة مرتبطة بوردية تمت تسوية درجها — لا يمكن تعديلها",
        )

    # An approved month is sealed. Approving a discount rewrites the invoice's
    # totals and would make the closed statement stop describing its month;
    # the invoice-adjustment path already refuses this. The month is the
    # salon's month, so convert the stored UTC stamp first.
    if invoice.created_at is not None and month_is_approved(
        db, utc_to_salon_naive(invoice.created_at)
    ):
        raise HTTPException(
            status_code=409,
            detail="الشهر معتمد ومقفل — لا يمكن اعتماد خصم على فواتيره",
        )


    # Atomic claim: only one reviewer can move a pending request forward.
    claimed = (
        db.query(DiscountApprovalRequest)
        .filter(DiscountApprovalRequest.id == request_id, DiscountApprovalRequest.status == "pending")
        .update({DiscountApprovalRequest.status: "processing"}, synchronize_session=False)
    )
    if claimed != 1:
        db.rollback()
        raise HTTPException(status_code=409, detail="Discount request is not pending")
    row.status = "processing"

    subtotal = Decimal(str(invoice.subtotal_amount or 0))
    if subtotal <= 0:
        subtotal = Decimal(str(invoice.total_amount or 0)) + Decimal(str(invoice.discount_amount or 0))
        invoice.subtotal_amount = subtotal

    requested_discount = Decimal(str(row.requested_discount_amount or 0))
    if requested_discount > subtotal:
        # Refuse instead of silently granting less than was requested: the
        # approver saw the requested figure and the invoice would disagree
        # with the decision record. The pending claim above is rolled back so
        # the request stays reviewable.
        db.rollback()
        raise HTTPException(
            status_code=400,
            detail="الخصم المطلوب يتجاوز إجمالي الفاتورة قبل الخصم",
        )

    invoice.discount_amount = requested_discount
    # Recompute VAT + final total so approval never drops tax:
    # total_amount = (subtotal - discount) + tax_amount
    from app.core.invoice_totals import recompute_invoice_totals

    recompute_invoice_totals(invoice)

    # The stored PDF shows the pre-discount total; sending or downloading it
    # after this approval would hand the customer a document that disagrees
    # with the invoice. Regenerate on next read.
    invoice.pdf_path = None

    row.status = "approved"
    row.decision_note = payload.decision_note
    row.approved_by_user_id = current_user.id
    row.approved_at = utc_now_naive()

    db.add(invoice)
    db.add(row)
    log_activity(
        db,
        user_id=current_user.id,
        action="discount_request_approved",
        entity_type="discount_approval_request",
        entity_id=row.id,
        description=f"Approved discount request for invoice {invoice.invoice_no}",
    )
    record_approval_event(
        db,
        kind="discounts",
        source_id=row.id,
        action="approve",
        from_status="pending",
        to_status=row.status,
        actor_id=current_user.id,
        note=row.decision_note,
    )
    db.commit()
    db.refresh(row)
    return _serialize_request(row)


@router.post("/{request_id}/reject")
def reject_discount_request(
    request_id: int,
    payload: DiscountApprovalDecision,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_discount_approver),
):
    row = db.query(DiscountApprovalRequest).filter(DiscountApprovalRequest.id == request_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Discount request not found")
    if row.status != "pending":
        raise HTTPException(status_code=400, detail="Discount request is not pending")
    if row.requested_by_user_id == current_user.id:
        raise HTTPException(status_code=403, detail="لا يمكنك رفض طلب أنشأته بنفسك")


    # Atomic claim: only one reviewer can move a pending request forward.
    claimed = (
        db.query(DiscountApprovalRequest)
        .filter(DiscountApprovalRequest.id == request_id, DiscountApprovalRequest.status == "pending")
        .update({DiscountApprovalRequest.status: "processing"}, synchronize_session=False)
    )
    if claimed != 1:
        db.rollback()
        raise HTTPException(status_code=409, detail="Discount request is not pending")
    row.status = "processing"

    row.status = "rejected"
    row.decision_note = payload.decision_note
    row.approved_by_user_id = current_user.id
    row.approved_at = utc_now_naive()
    db.add(row)
    log_activity(
        db,
        user_id=current_user.id,
        action="discount_request_rejected",
        entity_type="discount_approval_request",
        entity_id=row.id,
        description=f"Rejected discount request {row.id}",
    )
    record_approval_event(
        db,
        kind="discounts",
        source_id=row.id,
        action="reject",
        from_status="pending",
        to_status=row.status,
        actor_id=current_user.id,
        note=row.decision_note,
    )
    db.commit()
    db.refresh(row)
    return _serialize_request(row)




"""Manual DSAR (data-subject access / erasure) endpoints for customers.

Owner/admin only: these are the two buttons an owner presses when a customer
asks what is held about them, or asks to be forgotten. See
``docs/security/PII_RETENTION.md`` for the runbook.

* ``GET  /customers/{id}/dsar/export`` -- full JSON export, audited.
* ``POST /customers/{id}/dsar/erase``  -- anonymize + disable public account,
  audited, financial records kept.

Neither handler deletes invoices, payments or cash movements: erasure removes
the identity, not the books.
"""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import require_owner
from app.core.audit import audit_log, audit_log_atomic
from app.db.session import get_db
from app.models.customer import Customer
from app.models.user import User
from app.services import customer_dsar_service as dsar

router = APIRouter(prefix="/customers", tags=["Customers"])

REASON_MIN_LENGTH = 3
REASON_MAX_LENGTH = 500


class CustomerDsarEraseRequest(BaseModel):
    """Body of the erasure request.

    Fields are intentionally loose here and validated in the handler: the
    contract is a 400 with an Arabic message (missing confirmation, bad
    reason), not FastAPI's 422 validation envelope.
    """

    confirm: bool = False
    reason: str = ""


def _get_customer(db: Session, customer_id: int) -> Customer:
    customer = (
        db.query(Customer).filter(Customer.customer_id == customer_id).first()
    )
    if not customer:
        raise HTTPException(status_code=404, detail="العميل غير موجود")
    return customer


@router.get("/{customer_id}/dsar/export")
def export_customer_dsar(
    customer_id: int,
    request: Request,
    reason: str | None = Query(
        None,
        max_length=REASON_MAX_LENGTH,
        description="سبب التصدير (يُسجَّل في سجل التدقيق، بلا بيانات شخصية)",
    ),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner),
):
    """Export everything held about one customer as JSON (owner/admin only)."""
    customer = _get_customer(db, customer_id)
    payload = dsar.build_customer_export(db, customer)

    # Audit: actor + customer_id + reason, never the exported PII itself.
    audit_log(
        db,
        request,
        current_user,
        action=dsar.DSAR_EXPORT_ACTION,
        entity_type="customer",
        entity_id=customer_id,
        description={"reason": (reason or "").strip()},
    )
    return payload


@router.post("/{customer_id}/dsar/erase")
def erase_customer_dsar(
    customer_id: int,
    payload: CustomerDsarEraseRequest,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner),
):
    """Anonymize one customer and disable their public account (owner/admin).

    Requires ``confirm=true`` and a documented reason. Invoices, payments,
    cash transactions, payroll and expenses are kept as-is; only the
    identity-bearing columns of the customer row are scrubbed. A second call
    on an already-erased customer is a 400, not a silent success.
    """
    customer = _get_customer(db, customer_id)

    reason = (payload.reason or "").strip()
    if not payload.confirm:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="يجب تأكيد المحو (confirm=true)",
        )
    if not (REASON_MIN_LENGTH <= len(reason) <= REASON_MAX_LENGTH):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "سبب المحو مطلوب ويجب أن يكون بين "
                f"{REASON_MIN_LENGTH} و{REASON_MAX_LENGTH} حرفًا"
            ),
        )
    if dsar.is_anonymized(customer):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="تم محو بيانات هذا العميل مسبقًا",
        )

    result = dsar.anonymize_customer(db, customer)
    # Same transaction as the erasure: the audit row cannot be lost while the
    # PII is gone. Description carries ids/reason only, never the old values.
    audit_log_atomic(
        db,
        request,
        current_user,
        action=dsar.DSAR_ERASE_ACTION,
        entity_type="customer",
        entity_id=customer_id,
        description={"reason": reason, **result},
    )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="تعذر محو بيانات العميل — تعارض في قيود قاعدة البيانات",
        )

    return {"anonymized": True, **result}

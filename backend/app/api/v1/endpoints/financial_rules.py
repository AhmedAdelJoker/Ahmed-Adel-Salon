from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session, joinedload

from app.api.deps import require_owner, require_owner_or_manager
from app.db.session import get_db
from app.models.business_settings import BusinessSettings
from app.models.financial_rule_version import FinancialRuleVersion
from app.models.user import User
from app.services.activity_service import log_activity
from app.services.manager_approval_service import (
    PURPOSE_FINANCIAL_RULES_UPDATE,
    consume_manager_approval,
)
from app.services.financial_policy import (
    get_financial_policy,
    is_rule_method_enabled,
    sanitize_financial_rules,
    save_financial_policy,
)

router = APIRouter(prefix="/financial-rules", tags=["Financial Rules"])


class EnabledPaymentMethodsPayload(BaseModel):
    cash: bool = True
    card: bool = True
    wallet: bool = True
    instapay: bool = True
    mada: bool = False

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class IncomeTaxBracketPayload(BaseModel):
    up_to: float | None = Field(default=None, gt=0)
    rate: float = Field(default=0, ge=0, le=100)

    model_config = ConfigDict(
        alias_generator=to_camel, populate_by_name=True, extra="forbid"
    )


class FinancialRulesPayload(BaseModel):
    tax_rate: float = Field(default=0, ge=0, le=100)
    cashier_discount_limit: float = Field(default=50, ge=0, le=100)
    require_discount_reason: bool = True
    require_manager_approval_above_limit: bool = True
    require_open_shift_for_invoices: bool = True
    lock_invoices_after_shift_close: bool = True
    allow_negative_inventory: bool = False
    enable_product_cost_tracking: bool = True
    enable_expense_approval: bool = True
    enable_suspicious_discount_alerts: bool = True
    max_invoice_without_approval: float = Field(default=5000, ge=0)
    max_cash_discrepancy_without_note: float = Field(default=0, ge=0)
    enable_auto_shift_close: bool = True
    auto_lock_shift_hours: float = Field(default=24, ge=0)
    shift_auto_close_grace_period: float = Field(default=30, ge=0)
    shift_close_warning_minutes: float = Field(default=15, ge=0)
    default_payment_method: str = "cash"
    enabled_payment_methods: EnabledPaymentMethodsPayload = EnabledPaymentMethodsPayload()
    payroll_tax_enabled: bool = False
    social_insurance_employee_rate: float = Field(default=11, ge=0, le=100)
    social_insurance_monthly_cap: float = Field(default=16700, ge=0)
    social_insurance_monthly_min: float = Field(default=2700, ge=0)
    income_tax_annual_exemption: float = Field(default=20000, ge=0)
    income_tax_brackets: list[IncomeTaxBracketPayload] = Field(default_factory=list)
    require_second_approver_for_sensitive_rules: bool = False
    service_charge_rate: float = Field(default=0, ge=0, le=100)
    service_charge_taxable: bool = False
    # Second-approver token for sensitive changes (maker–checker), minted
    # by POST /auth/manager-approval with purpose
    # "financial_rules_update" by a DIFFERENT owner/admin. Never stored,
    # never echoed back.
    approval_token: str | None = Field(default=None, max_length=2048)
    version: int = Field(default=1, ge=1)
    expected_version: int | None = Field(default=None, ge=1)
    # Optional change reason, stored on the version-history row (never in
    # the policy document itself). Owners should give one for tax/rail
    # changes; it stays optional so existing API clients keep working.
    reason: str | None = Field(default=None, max_length=500)

    # Unknown keys must fail loudly instead of being silently dropped: that is
    # exactly how two owner rules went missing earlier.
    model_config = ConfigDict(
        alias_generator=to_camel, populate_by_name=True, extra="forbid"
    )


def _sync_policy_to_engine(db: Session, rules: dict) -> None:
    """Fan the owner's rules out to the tables the engine actually reads.

    Invoices read VAT and the cashier discount cap from business_settings, and
    the POS reads its accepted payment channels from the same row. Writing only
    the runtime JSON left the till using the old values. The endpoint now owns
    both writes, so a PUT from any client (not just this page) takes effect.
    """
    settings = db.query(BusinessSettings).first()
    if settings is None:
        return

    settings.tax_rate = Decimal(str(rules.get("taxRate", 0) or 0))
    settings.service_charge_rate = Decimal(str(rules.get("serviceChargeRate", 0) or 0))
    settings.service_charge_taxable = bool(rules.get("serviceChargeTaxable", False))
    settings.cashier_discount_limit_type = "percent"
    settings.cashier_discount_limit_value = Decimal(
        str(rules.get("cashierDiscountLimit", 50) or 0)
    )
    try:
        settings.shift_auto_close_grace_period = int(
            rules.get("shiftAutoCloseGracePeriod", 30) or 0
        )
    except (TypeError, ValueError):
        settings.shift_auto_close_grace_period = 30

    methods = rules.get("enabledPaymentMethods", {}) or {}
    settings.allow_cash = bool(methods.get("cash", True))
    # Mada settles on the card rail; either switch opening the rail keeps the
    # settlement row usable, while the rule key still gates each method.
    settings.allow_bank_card = bool(methods.get("card", True)) or bool(
        methods.get("mada", False)
    )
    settings.allow_vodafone_cash = bool(methods.get("wallet", True))
    settings.allow_instapay = bool(methods.get("instapay", True))
    db.add(settings)


@router.get("", response_model=FinancialRulesPayload, response_model_exclude={"expected_version", "approval_token"})
def read_financial_rules(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner),
):
    del current_user
    policy = get_financial_policy(db)
    settings = db.query(BusinessSettings).first()
    policy["version"] = settings.version if settings else 1
    return policy


@router.put("", response_model=FinancialRulesPayload, response_model_exclude={"expected_version", "approval_token"})
def update_financial_rules(
    payload: FinancialRulesPayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner),
):
    settings = db.query(BusinessSettings).first()
    current_version = settings.version if settings else 1
    if (
        payload.expected_version is not None
        and payload.expected_version != current_version
    ):
        raise HTTPException(status_code=409, detail="القواعد المالية تغيّرت من جهة أخرى، حدّث الصفحة وحاول مجددًا")

    previous = get_financial_policy(db)
    # Partial writes merge onto the stored policy. Every payload field has a
    # default, so dumping the whole model would silently reset every rule the
    # caller did not mention back to its default. Only fields the client
    # actually sent (exclude_unset) override the stored values; the nested
    # payment-method switches merge the same way.
    incoming = payload.model_dump(
        by_alias=True,
        exclude={"version", "expected_version", "reason", "approval_token"},
        exclude_unset=True,
    )
    merged = dict(previous)
    for key, value in incoming.items():
        if key == "enabledPaymentMethods" and isinstance(value, dict):
            merged[key] = {**(previous.get(key) or {}), **value}
        else:
            merged[key] = value

    # Maker–checker for sensitive rails: when the owner has switched it on,
    # changing the VAT rate or the enabled payment channels needs a SECOND
    # active owner/admin to co-sign with their own password. The flag itself
    # can be switched by the owner alone (bootstrap), and non-sensitive
    # edits never need a co-signer.
    sensitive_changed = (
        Decimal(str(merged.get("taxRate", 0) or 0))
        != Decimal(str(previous.get("taxRate", 0) or 0))
        or (merged.get("enabledPaymentMethods") or {})
        != (previous.get("enabledPaymentMethods") or {})
    )
    if merged.get("requireSecondApproverForSensitiveRules") and sensitive_changed:
        try:
            approver = consume_manager_approval(
                db,
                payload.approval_token,
                purpose=PURPOSE_FINANCIAL_RULES_UPDATE,
                requester_id=int(current_user.id),
            )
        except HTTPException as exc:
            if exc.status_code == 403:
                raise HTTPException(
                    status_code=403, detail="SECOND_APPROVER_REQUIRED"
                ) from exc
            raise
        # Maker–checker is meaningless if the maker co-signs their own
        # change: a different owner/admin must hold the token.
        if approver.id == current_user.id:
            raise HTTPException(status_code=403, detail="SECOND_APPROVER_REQUIRED")

    updated = save_financial_policy(db, merged)
    _sync_policy_to_engine(db, updated)
    db.flush()
    # Re-query: save_financial_policy creates the settings row when none
    # exists yet, and the `settings` snapshot above is still None in that
    # case — bumping the version on it silently dropped the increment (the
    # response claimed version+1 while the stored row stayed at 1, defeating
    # the optimistic lock on the next save).
    saved_settings = db.query(BusinessSettings).first()
    if saved_settings is None:  # pragma: no cover - save just flushed the row
        raise HTTPException(status_code=500, detail="تعذّر حفظ القواعد المالية")
    if payload.expected_version is not None:
        # Atomic compare-and-swap: the version only advances when it still
        # equals what the writer read, so two concurrent saves cannot both
        # pass a read-then-write check and clobber each other.
        bumped = (
            db.query(BusinessSettings)
            .filter(
                BusinessSettings.id == saved_settings.id,
                BusinessSettings.version == payload.expected_version,
            )
            .update({"version": payload.expected_version + 1}, synchronize_session=False)
        )
        if bumped != 1:
            db.rollback()
            raise HTTPException(status_code=409, detail="القواعد المالية تغيّرت من جهة أخرى، حدّث الصفحة وحاول مجددًا")
        updated["version"] = payload.expected_version + 1
    else:
        saved_settings.version = (saved_settings.version or current_version) + 1
        db.add(saved_settings)
        updated["version"] = saved_settings.version
    # Immutable version history in the SAME transaction: the rules, the
    # mirrored engine columns, the version bump and this row commit — or
    # roll back — together.
    db.add(
        FinancialRuleVersion(
            version=updated["version"],
            changed_by_id=current_user.id,
            reason=(payload.reason.strip() if payload.reason and payload.reason.strip() else None),
            old_values=previous,
            new_values={k: v for k, v in updated.items() if k != "version"},
        )
    )
    db.flush()
    # Commit the rules explicitly BEFORE the audit log. log_activity also
    # commits internally (and swallows/rolls back on failure); relying on it
    # meant this endpoint could report "saved" for a write that a later
    # rollback in the log call silently undid. Now the save is durable first,
    # and a failed audit entry can only lose the log line — never the rules.
    db.commit()
    log_activity(
        db,
        user_id=current_user.id,
        action="update_financial_rules",
        entity_type="financial_rules",
        description="تم تحديث القواعد المالية",
        old_values=previous,
        new_values=updated,
    )
    return updated


@router.get("/history")
def read_financial_rules_history(
    limit: int = Query(default=30, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner),
):
    """Newest-first structured history of rule saves (before/after + reason)."""
    del current_user
    rows = (
        db.query(FinancialRuleVersion)
        .options(joinedload(FinancialRuleVersion.changed_by))
        .order_by(FinancialRuleVersion.id.desc())
        .limit(limit)
        .all()
    )
    return [
        {
            "id": row.id,
            "version": row.version,
            "changed_by_id": row.changed_by_id,
            "changed_by_name": (
                (row.changed_by.full_name or row.changed_by.username)
                if row.changed_by
                else None
            ),
            "reason": row.reason,
            "old_values": row.old_values,
            "new_values": row.new_values,
            "created_at": row.created_at,
        }
        for row in rows
    ]


class FinancialRulesPreviewRequest(BaseModel):
    """A candidate policy (partial is fine) plus one sample sale."""

    policy: FinancialRulesPayload | None = None
    subtotal: float = Field(default=0, ge=0)
    discount_amount: float = Field(default=0, ge=0)
    payment_method: str = "cash"
    role: str = "cashier"

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="forbid")


@router.post("/preview")
def preview_financial_rules(
    payload: FinancialRulesPreviewRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_manager),
):
    """Simulate a candidate policy on one sample sale — no writes.

    Merges the candidate onto the stored policy exactly like a PUT would,
    sanitizes it, then reports the till outcomes an owner wants to see
    before saving: VAT amount, whether the discount fits the cashier cap,
    whether manager approval would trigger, and whether the payment
    channel is enabled under the candidate rails.
    """
    del current_user
    previous = get_financial_policy(db)
    merged = dict(previous)
    if payload.policy is not None:
        incoming = payload.policy.model_dump(
            by_alias=True,
            exclude={"version", "expected_version", "reason", "approval_token"},
            exclude_unset=True,
        )
        for key, value in incoming.items():
            if key == "enabledPaymentMethods" and isinstance(value, dict):
                merged[key] = {**(previous.get(key) or {}), **value}
            else:
                merged[key] = value
    candidate = sanitize_financial_rules(merged)

    subtotal = Decimal(str(payload.subtotal or 0)).quantize(Decimal("0.01"))
    discount = Decimal(str(payload.discount_amount or 0)).quantize(Decimal("0.01"))
    if discount > subtotal:
        discount = subtotal
    taxable = (subtotal - discount).quantize(Decimal("0.01"))
    tax_rate = Decimal(str(candidate.get("taxRate", 0) or 0)).quantize(Decimal("0.01"))
    tax_amount = (taxable * tax_rate / Decimal("100")).quantize(Decimal("0.01"))
    final_total = (taxable + tax_amount).quantize(Decimal("0.01"))

    discount_cap = (
        subtotal * Decimal(str(candidate.get("cashierDiscountLimit", 0) or 0)) / Decimal("100")
    ).quantize(Decimal("0.01"))
    approval_limit = Decimal(str(candidate.get("maxInvoiceWithoutApproval", 0) or 0))
    role = str(payload.role or "cashier").strip().lower()

    return {
        "tax_rate": float(tax_rate),
        "taxable_amount": float(taxable),
        "tax_amount": float(tax_amount),
        "final_total": float(final_total),
        "discount_cap": float(discount_cap),
        "discount_within_cap": bool(discount <= discount_cap),
        "discount_reason_required": bool(
            candidate.get("requireDiscountReason") and discount > 0
        ),
        "manager_approval_required": bool(
            candidate.get("requireManagerApprovalAboveLimit")
            and approval_limit > 0
            and final_total > approval_limit
            and role == "cashier"
        ),
        "payment_method_enabled": is_rule_method_enabled(candidate, payload.payment_method),
        "policy": candidate,
    }

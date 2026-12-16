from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel
from fastapi import APIRouter, Depends, HTTPException, Query
from datetime import date, datetime, time, timedelta

from sqlalchemy import String, cast, or_
from sqlalchemy.orm import Session, joinedload

from app.api.deps import require_owner, require_owner_or_manager
from app.core.clock import salon_to_utc_naive
from app.core.errors import http_error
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

# Keys whose change is "sensitive" for maker–checker purposes when the
# owner has switched the second approver on. Gradually expanded from the
# original tax+rails pair: the cashier cap, service charge and the payroll
# statutory inputs move money just as directly. Keep this list in sync
# with SENSITIVE_RULE_KEYS in the frontend hook.
SENSITIVE_RULE_KEYS = (
    "taxRate",
    "enabledPaymentMethods",
    "cashierDiscountLimit",
    "serviceChargeRate",
    "serviceChargeTaxable",
    "payrollTaxEnabled",
    "socialInsuranceEmployeeRate",
    "socialInsuranceMonthlyCap",
    "socialInsuranceMonthlyMin",
    "incomeTaxAnnualExemption",
    "incomeTaxBrackets",
    "payrollEffectiveFrom",
    "payrollTaxPlugin",
)

_SENSITIVE_NUMERIC_KEYS = {
    "taxRate",
    "cashierDiscountLimit",
    "serviceChargeRate",
    "socialInsuranceEmployeeRate",
    "socialInsuranceMonthlyCap",
    "socialInsuranceMonthlyMin",
    "incomeTaxAnnualExemption",
}


def _sensitive_changed(previous: dict, merged: dict) -> bool:
    for key in SENSITIVE_RULE_KEYS:
        before = previous.get(key)
        after = merged.get(key)
        if key in _SENSITIVE_NUMERIC_KEYS:
            if Decimal(str(before or 0)) != Decimal(str(after or 0)):
                return True
        elif before != after:
            return True
    return False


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
    payroll_tax_plugin: str = Field(default="egypt", max_length=32)
    base_currency: str = Field(default="EGP", max_length=3)
    exchange_rates: dict[str, float] = Field(
        default_factory=lambda: {"USD": 50.5, "EUR": 54.8, "SAR": 13.45, "KWD": 164.2, "AED": 13.75}
    )
    payroll_effective_from: str | None = Field(
        default=None, max_length=10, pattern=r"^\d{4}-\d{2}(-\d{2})?$"
    )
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
    # Change reason, stored on the version-history row (never in the
    # policy document itself). Optional for ordinary edits; REQUIRED
    # whenever the maker–checker gate is active and a sensitive key
    # changed (enforced in the PUT handler, checked before the token so a
    # missing reason never burns the approver's single-use token).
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
    # The rules key is a PERCENT cap. Shops that configured an EGP amount
    # cap through business settings keep it: silently rewriting their
    # type to "percent" turned a 100 EGP cap into 100% (unlimited). Only
    # percent-mode rows follow the rules document.
    from app.core.pos import PERCENT_LIMIT_TYPES

    _limit_type = str(
        getattr(settings, "cashier_discount_limit_type", "percent") or "percent"
    ).strip().lower()
    if _limit_type in PERCENT_LIMIT_TYPES:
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
    # Default tender mirror: sanitize already allowlists the value.
    settings.default_payment_method = str(
        rules.get("defaultPaymentMethod") or "cash"
    )
    db.add(settings)


@router.get("", response_model=FinancialRulesPayload, response_model_exclude={"expected_version", "approval_token"})
def read_financial_rules(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner),
):
    del current_user
    policy = get_financial_policy(db)
    settings = db.query(BusinessSettings).first()
    policy["version"] = (
        (getattr(settings, "financial_rules_version", None) or 1)
        if settings
        else 1
    )
    return policy


def _commit_policy_update(
    db: Session,
    current_user: User,
    previous: dict,
    merged: dict,
    *,
    expected_version: int,
    reason: str | None,
    approval_token: str | None,
    log_action: str,
    log_description: str,
) -> dict:
    """Gate, persist, CAS-bump, version and audit one policy document.

    Shared by the PUT handler and history restore so both paths get
    the maker–checker gate, atomic version bump, engine sync and
    immutable version row semantics exactly once.
    """
    # Maker–checker for sensitive changes: when the owner has switched it
    # on, touching SENSITIVE_RULE_KEYS needs a SECOND active owner/admin
    # to co-sign with their own password, plus a written change reason.
    # The gate reads BOTH the stored flag and the incoming one: checking
    # only the merged document let a writer switch the flag off in the
    # same PUT as a tax change and skip the co-signer entirely. The flag
    # alone (no sensitive key touched) can still be switched solo.
    sensitive_changed = _sensitive_changed(previous, merged)
    gate_active = bool(
        previous.get("requireSecondApproverForSensitiveRules")
        or merged.get("requireSecondApproverForSensitiveRules")
    )
    if gate_active and sensitive_changed:
        # Reason first: it is cheap to check, and a missing reason must
        # never burn the approver's single-use token.
        if not (reason and reason.strip()):
            raise http_error(
                422,
                "CHANGE_REASON_REQUIRED",
                "سبب التغيير مطلوب عند تعديل قاعدة مالية حسّاسة",
            )
        try:
            approver = consume_manager_approval(
                db,
                approval_token,
                purpose=PURPOSE_FINANCIAL_RULES_UPDATE,
                requester_id=int(current_user.id),
            )
        except HTTPException as exc:
            if exc.status_code == 403:
                raise http_error(
                    403,
                    "SECOND_APPROVER_REQUIRED",
                    "هذا التعديل يتطلب اعتماد مالك/مشرف ثانٍ مختلف",
                ) from exc
            raise
        # Maker–checker is meaningless if the maker co-signs their own
        # change: a different owner/admin must hold the token.
        if approver.id == current_user.id:
            raise http_error(
                403,
                "SECOND_APPROVER_REQUIRED",
                "لا يمكن اعتماد تعديلك بنفسك — يلزم مالك/مشرف ثانٍ مختلف",
            )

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
        raise http_error(500, "FINANCIAL_RULES_SAVE_FAILED", "تعذّر حفظ القواعد المالية")
    # Atomic compare-and-swap on the DEDICATED financial-rules counter:
    # the version only advances when it still equals what the writer
    # read, so two concurrent saves cannot both pass a read-then-write
    # check and clobber each other. The shared settings version also
    # bumps (settings readers must notice the mirrored columns moved),
    # but settings writes no longer bump this counter — unrelated
    # sections cannot spuriously 409 the rules page anymore.
    bumped = (
        db.query(BusinessSettings)
        .filter(
            BusinessSettings.id == saved_settings.id,
            BusinessSettings.financial_rules_version == expected_version,
        )
        .update(
            {
                "version": BusinessSettings.version + 1,
                "financial_rules_version": expected_version + 1,
            },
            synchronize_session=False,
        )
    )
    if bumped != 1:
        db.rollback()
        raise http_error(
            409,
            "VERSION_CONFLICT",
            "القواعد المالية تغيّرت من جهة أخرى، حدّث الصفحة وحاول مجددًا",
        )
    updated["version"] = expected_version + 1
    # Immutable version history in the SAME transaction: the rules, the
    # mirrored engine columns, the version bump and this row commit — or
    # roll back — together.
    db.add(
        FinancialRuleVersion(
            version=updated["version"],
            changed_by_id=current_user.id,
            reason=(reason.strip() if reason and reason.strip() else None),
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
        action=log_action,
        entity_type="financial_rules",
        description=log_description,
        old_values=previous,
        new_values=updated,
    )
    return updated


@router.put("", response_model=FinancialRulesPayload, response_model_exclude={"expected_version", "approval_token"})
def update_financial_rules(
    payload: FinancialRulesPayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner),
):
    settings = db.query(BusinessSettings).first()
    current_version = (
        (getattr(settings, "financial_rules_version", None) or 1)
        if settings
        else 1
    )
    # Optimistic locking is mandatory on this endpoint: a PUT without
    # expectedVersion used to take a blind-bump path that silently
    # lost-update a concurrent writer. The field stays optional in the
    # shared payload schema (preview reuses it), so enforce it here —
    # after the role dependency, so a manager still gets a clean 403.
    if payload.expected_version is None:
        raise http_error(
            422,
            "EXPECTED_VERSION_REQUIRED",
            "يلزم إرسال expectedVersion مع أي حفظ للقواعد المالية",
        )
    if payload.expected_version != current_version:
        raise http_error(
            409,
            "VERSION_CONFLICT",
            "القواعد المالية تغيّرت من جهة أخرى، حدّث الصفحة وحاول مجددًا",
        )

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

    return _commit_policy_update(
        db,
        current_user,
        previous,
        merged,
        expected_version=int(payload.expected_version or 0),
        reason=payload.reason,
        approval_token=payload.approval_token,
        log_action="update_financial_rules",
        log_description="تم تحديث القواعد المالية",
    )



class FinancialRulesRestorePayload(BaseModel):
    """Restore target: the version the writer read plus gate material."""

    expected_version: int = Field(..., ge=1)
    reason: str | None = Field(default=None, max_length=500)
    approval_token: str | None = Field(default=None, max_length=2048)

    model_config = ConfigDict(
        alias_generator=to_camel, populate_by_name=True, extra="forbid"
    )


@router.post("/history/{row_id}/restore", response_model=FinancialRulesPayload, response_model_exclude={"expected_version", "approval_token"})
def restore_financial_rules(
    row_id: int,
    payload: FinancialRulesRestorePayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner),
):
    """Re-apply a recorded version's policy document as a new save.

    Goes through the exact PUT commit path (maker–checker when the
    restore touches sensitive keys, atomic CAS on expectedVersion,
    engine sync, fresh FinancialRuleVersion row), so a restore is
    itself auditable and reversible.
    """
    settings = db.query(BusinessSettings).first()
    current_version = (
        (getattr(settings, "financial_rules_version", None) or 1)
        if settings
        else 1
    )
    if payload.expected_version != current_version:
        raise http_error(
            409,
            "VERSION_CONFLICT",
            "القواعد المالية تغيّرت من جهة أخرى، حدّث الصفحة وحاول مجددًا",
        )
    row = (
        db.query(FinancialRuleVersion)
        .filter(FinancialRuleVersion.id == row_id)
        .first()
    )
    if row is None:
        raise http_error(
            404,
            "FINANCIAL_RULE_VERSION_NOT_FOUND",
            "نسخة القواعد المطلوب استعادتها غير موجودة",
        )
    previous = get_financial_policy(db)
    merged = dict(previous)
    merged.update(row.new_values or {})
    reason = (
        payload.reason.strip()
        if payload.reason and payload.reason.strip()
        else f"restore:v{row.version}"
    )
    return _commit_policy_update(
        db,
        current_user,
        previous,
        merged,
        expected_version=payload.expected_version,
        reason=reason,
        approval_token=payload.approval_token,
        log_action="restore_financial_rules",
        log_description="تمت استعادة نسخة سابقة من القواعد المالية",
    )

@router.get("/history")
def read_financial_rules_history(
    limit: int = Query(default=30, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    q: str | None = Query(default=None, max_length=100),
    actor: str | None = Query(default=None, max_length=100),
    from_date: date | None = Query(default=None),
    to_date: date | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner),
):
    """Newest-first structured history of rule saves (before/after + reason).

    `q` filters server-side across the reason, the actor's name/username
    and the version number; `actor` and the `from_date`/`to_date` range
    narrow it further, so search stays correct beyond one page.
    """
    del current_user
    query = db.query(FinancialRuleVersion).options(
        joinedload(FinancialRuleVersion.changed_by)
    )
    # Half-open ranges keep the created_at index usable (func.date() would
    # force a scan), and the bounds are salon days converted to the stored
    # naive-UTC convention: a Cairo event after midnight stays on its day.
    if from_date is not None:
        query = query.filter(
            FinancialRuleVersion.created_at
            >= salon_to_utc_naive(datetime.combine(from_date, time.min))
        )
    if to_date is not None:
        query = query.filter(
            FinancialRuleVersion.created_at
            < salon_to_utc_naive(
                datetime.combine(to_date + timedelta(days=1), time.min)
            )
        )
    if actor and actor.strip():
        term = f"%{actor.strip()}%"
        query = query.filter(
            FinancialRuleVersion.changed_by_id.in_(
                db.query(User.id).filter(
                    or_(User.username.ilike(term), User.full_name.ilike(term))
                )
            )
        )
    if q and q.strip():
        term = f"%{q.strip()}%"
        actor_match = (
            db.query(User.id)
            .filter(
                User.id == FinancialRuleVersion.changed_by_id,
                or_(User.username.ilike(term), User.full_name.ilike(term)),
            )
            .exists()
        )
        query = query.filter(
            or_(
                FinancialRuleVersion.reason.ilike(term),
                cast(FinancialRuleVersion.version, String).ilike(term),
                actor_match,
            )
        )
    rows = (
        query.order_by(FinancialRuleVersion.id.desc())
        .offset(offset)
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

    result = {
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
    }
    # The full merged candidate is the owner's effective policy; GET is
    # owner-only, so only owners/admins get it echoed back. Managers and
    # accountants previewing a sale see the simulated outcomes only.
    if str(getattr(current_user, "role", "") or "").strip().lower() in ("owner", "admin"):
        result["policy"] = candidate
    return result

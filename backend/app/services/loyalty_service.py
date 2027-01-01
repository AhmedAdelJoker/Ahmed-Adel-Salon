from sqlalchemy.orm import Session
from app.models.customer import Customer
from app.models.business_settings import BusinessSettings
from app.models.loyalty_ledger import LoyaltyLedgerEntry
from decimal import Decimal
from datetime import datetime, timedelta
import json
from app.core.clock import as_utc_naive, utc_now_naive
from app.core.locking import lock_one, supports_row_lock


# `current_tier` stores the owner-editable display name, so legacy rows mix
# "Bronze", "برونزي", "ذهبي"... The UI normalizes for display, but writes
# should stop producing new variants for the built-in ladder. Unknown custom
# names (e.g. "Platinum") are preserved verbatim.
_TIER_NAME_ALIASES = {
    "bronze": "bronze",
    "برونزي": "bronze",
    "silver": "silver",
    "فضي": "silver",
    "gold": "gold",
    "ذهبي": "gold",
}

# The one shared placeholder row the till reuses for every phone-less guest
# (created in pos_checkout_service.resolve_customer / invoices drafts).
WALK_IN_FIRST_NAME = "Walk-in"


def is_walk_in_customer(customer: Customer | None) -> bool:
    """Whether this is the shared anonymous Walk-in row.

    One row serves every anonymous visitor, so it must never earn points or
    visits, hold a redeemable balance, or unlock a tier discount: the next
    guest would inherit the previous one's. Loyalty identity is a real
    customer record (phone/name), and this placeholder is neither -- invoices
    keep pointing at it only because the FK needs a row.
    """
    if customer is None:
        return False
    return (
        str(customer.first_name or "").strip().casefold()
        == WALK_IN_FIRST_NAME.casefold()
    )


def canonical_tier_name(name) -> str:
    raw = str(name or "").strip()
    if not raw:
        return "bronze"
    return _TIER_NAME_ALIASES.get(raw.lower(), raw)


def _normalize_loyalty_settings(raw):
    """يوحّد مفاتيح snake/camel المحفوظة في عمود JSON ويؤمّن القيم قبل الحساب.

    عمود loyalty_settings حرة التخزين، وواجهات قديمة قد تكون حفظت camelCase
    (pointsPerEgp) — القراءة هنا يجب أن تتقبل الاثنين.
    """
    if not isinstance(raw, dict):
        return None

    def _num(*keys, default):
        for key in keys:
            try:
                if raw.get(key) is not None:
                    return float(raw[key])
            except (TypeError, ValueError):
                continue
        return default

    tiers = raw.get("tiers") if isinstance(raw.get("tiers"), list) else []
    normalized_tiers = []
    for tier in tiers:
        if not isinstance(tier, dict):
            continue
        try:
            min_visits = max(0, int(float(tier.get("min_visits", tier.get("minVisits", 0)) or 0)))
        except (TypeError, ValueError):
            min_visits = 0
        try:
            discount = min(100.0, max(0.0, float(tier.get("discount_percent", tier.get("discountPercent", 0)) or 0)))
        except (TypeError, ValueError):
            discount = 0.0
        normalized_tiers.append(
            {
                "name": str(tier.get("name", "")).strip(),
                "min_visits": min_visits,
                "discount_percent": discount,
                "color": tier.get("color") or "bg-accent",
            }
        )

    enabled = raw.get("enabled")
    try:
        expiry_months = min(
            120,
            max(0, int(float(raw.get("points_expiry_months", raw.get("pointsExpiryMonths", 0)) or 0))),
        )
    except (TypeError, ValueError):
        expiry_months = 0

    return {
        "enabled": enabled is True or str(enabled).lower() == "true",
        "points_per_egp": _num("points_per_egp", "pointsPerEgp", default=0.1),
        "redemption_rate": _num("redemption_rate", "redemptionRate", default=0.5),
        "points_expiry_months": expiry_months,
        "tiers": normalized_tiers,
    }


def get_loyalty_settings(db: Session):
    # Normalized table first (setsec20261); JSON column is the fallback for
    # installs that have not run that migration yet.
    from app.services.settings_sections import (
        get_loyalty_config_row,
        loyalty_raw_from_row,
    )

    config_row = get_loyalty_config_row(db)
    if config_row is not None:
        return _normalize_loyalty_settings(loyalty_raw_from_row(config_row))

    settings = db.query(BusinessSettings).first()
    if settings and settings.loyalty_settings:
        raw = settings.loyalty_settings
        if isinstance(raw, str):
            try:
                raw = json.loads(raw)
            except (TypeError, ValueError):
                return None
        return _normalize_loyalty_settings(raw)
    return None


def _points_cutoff(months: int) -> datetime:
    return utc_now_naive() - timedelta(days=30 * months)


def _expire_stale_points(db: Session, customer: Customer, cutoff: datetime) -> bool:
    """تصفير رصيد عميل واحد إذا انتهت صلاحيته — المدة تُحسب من آخر كسب للنقاط.

    الأرصدة المكتسبة قبل إضافة عمود تاريخ الكسب (بلا تاريخ) تُعتبر صالحة
    حتى أول كسب جديد يثبّت بداية العد، كي لا نصفر أرصدة قائمة فجأة.
    """
    if not customer.loyalty_points or not customer.loyalty_points_earned_at:
        return False
    # PostgreSQL returns timestamptz values aware; SQLite returns them
    # naive. Normalizing keeps the comparison working on both engines
    # instead of raising TypeError and silently skipping the expiry.
    stale = as_utc_naive(customer.loyalty_points_earned_at) < as_utc_naive(cutoff)
    if stale:
        expired = Decimal(str(customer.loyalty_points or 0))
        customer.loyalty_points = 0
        customer.loyalty_points_earned_at = None
        if expired > 0:
            db.add(
                LoyaltyLedgerEntry(
                    customer_id=customer.customer_id,
                    entry_type="expire",
                    points=-expired,
                    balance_after=Decimal("0.00"),
                    note="points expired",
                )
            )
        return True
    return False


def sweep_expired_points(db: Session, customers) -> bool:
    """مسح أرصدة النقاط المنتهية قبل عرضها في مسارات قراءة العملاء.

    يعيد True إذا تغيّر رصيد واحد على الأقل — على المتصل عمل commit.

    كل رصيد منتهٍ يُثبَّت صفّه (SELECT … FOR UPDATE على المحركات التي تدعمه)
    قبل الحكم عليه: طلبان متزامنان كانا يقرآن نفس الرصيد القديم ويكتب كل منهما
    قيد «expire» له، فيخصمان الرصيد مرتين (CUST-26). القفل ينتظر حتى يُنهي
    الأول معاملته، ثم يُعاد قراءة الصف من قاعدة البيانات بدل نسخة الـ identity map.
    """
    if not customers:
        return False
    settings = get_loyalty_settings(db) or {}
    months = int(settings.get("points_expiry_months", 0) or 0)
    if months <= 0:
        return False
    cutoff = _points_cutoff(months)
    changed = False
    for customer in customers:
        if customer is None or not customer.loyalty_points or not customer.loyalty_points_earned_at:
            continue
        # Cheap pre-check before taking a lock: most rows are not stale.
        if as_utc_naive(customer.loyalty_points_earned_at) >= as_utc_naive(cutoff):
            continue
        locked = lock_one(
            db, Customer, customer.customer_id, id_column=Customer.customer_id
        )
        if locked is None:
            continue
        if supports_row_lock(db):
            # lock_one returns the identity-mapped instance with its stale
            # attributes; re-read now that the other transaction has committed.
            db.refresh(locked)
        if _expire_stale_points(db, locked, cutoff):
            changed = True
    return changed


def _tier_for_visits(tiers, visits: int):
    """The highest tier the visit count reaches — the one ladder rule.

    Three places need this answer (assigning a tier, refreshing one after a
    merge, and pricing the discount) and they used to compute it separately.
    Three copies of a ladder are three chances for the badge, the stored tier
    and the discount to disagree, so they share this function now.
    """
    ordered = sorted(tiers, key=lambda t: t.get("min_visits", 0), reverse=True)
    for tier in ordered:
        if visits >= tier.get("min_visits", 0):
            return tier
    return None


def update_customer_loyalty(
    db: Session,
    customer_id: int,
    amount_paid: Decimal,
    invoice_id: int | None = None,
):
    customer = lock_one(db, Customer, customer_id, id_column=Customer.customer_id)
    if not customer:
        return
    # The anonymous placeholder is not a person: accumulating visits/spend on
    # it would leak into the next guest's tier and discount.
    if is_walk_in_customer(customer):
        return

    settings = get_loyalty_settings(db)
    if not settings or not settings.get("enabled"):
        # Even if loyalty system is disabled, we still track spend and visits for future use
        customer.lifetime_spend += amount_paid
        customer.visits_count += 1
        return

    # 1. Update Spend and Visits
    customer.lifetime_spend += amount_paid
    customer.visits_count += 1

    # 2. Expire stale balance first, then earn fresh points — validity refreshes on every earn
    months = int(settings.get("points_expiry_months", 0) or 0)
    if months > 0:
        _expire_stale_points(db, customer, _points_cutoff(months))
    points_per_egp = Decimal(str(settings.get("points_per_egp", 0.1)))
    new_points = amount_paid * points_per_egp
    customer.loyalty_points += new_points
    customer.loyalty_points_earned_at = utc_now_naive()
    if new_points > 0:
        db.add(
            LoyaltyLedgerEntry(
                customer_id=customer.customer_id,
                invoice_id=invoice_id,
                entry_type="earn",
                points=new_points.quantize(Decimal("0.01")),
                balance_after=Decimal(str(customer.loyalty_points or 0)).quantize(Decimal("0.01")),
                note="points earned",
            )
        )

    # 3. Update Tier
    tiers = settings.get("tiers", [])
    tier = _tier_for_visits(tiers, int(customer.visits_count or 0))
    if tier is not None:
        customer.current_tier = canonical_tier_name(tier.get("name"))

    db.add(customer)
    # Note: We don't commit here, the caller should commit


def refresh_customer_tier(db: Session, customer: Customer) -> None:
    """Recompute the current tier from the aggregate visits_count.

    Used after a merge, where visits from two customers land on one row and
    the stored tier may no longer match the combined total.
    """
    settings = get_loyalty_settings(db)
    if not settings or not settings.get("enabled"):
        return
    tier = _tier_for_visits(
        settings.get("tiers", []), int(customer.visits_count or 0)
    )
    if tier is not None:
        customer.current_tier = canonical_tier_name(tier.get("name"))


def calculate_loyalty_discount(db: Session, customer_id: int, current_total: Decimal) -> Decimal:
    """Calculates the discount based on the customer's current tier.

    The tier is resolved from `visits_count`, not from the stored
    `current_tier` string. The stored name is a fragile key: it is written
    from the owner-editable tier names, so renaming a tier in settings, or a
    row still holding a legacy value ("Bronze" while the configured names are
    Arabic), silently voided the customer's discount. The visit count is the
    authority the tier is derived from in the first place — `update_customer_loyalty`
    and `refresh_customer_tier` both assign it that way — so it is what the
    price is matched on too, and the two can never disagree.

    A customer below the first rung of the ladder has no tier and therefore no
    discount. That is deliberate: honouring a stale stored name there would
    resurrect exactly the silent-discount-loss this function exists to close.
    """
    customer = db.query(Customer).filter(Customer.customer_id == customer_id).first()
    if not customer:
        return Decimal("0.00")
    if is_walk_in_customer(customer):
        return Decimal("0.00")

    settings = get_loyalty_settings(db)
    if not settings or not settings.get("enabled"):
        return Decimal("0.00")

    tiers = settings.get("tiers", [])
    if not tiers:
        return Decimal("0.00")

    tier = _tier_for_visits(tiers, int(customer.visits_count or 0))
    if tier is None:
        return Decimal("0.00")

    discount_percent = tier.get("discount_percent", 0)
    if discount_percent > 0:
        return (current_total * Decimal(str(discount_percent))) / Decimal("100")

    return Decimal("0.00")


def calculate_points_redemption(
    db: Session,
    customer_id: int,
    points_requested: Decimal | int | float,
    max_discountable_amount: Decimal,
) -> tuple[Decimal, Decimal]:
    """Compute how many points can be redeemed and the discount they buy.

    Returns (points_redeemed, redemption_discount). Both are quantized to 0.01.
    The redemption is capped by: available balance, configured redemption_rate,
    and the remaining discountable amount (never below zero).
    """
    try:
        requested = Decimal(str(points_requested or 0))
    except Exception:
        requested = Decimal("0.00")
    if requested <= 0:
        return Decimal("0.00"), Decimal("0.00")

    customer = db.query(Customer).filter(Customer.customer_id == customer_id).first()
    if not customer:
        return Decimal("0.00"), Decimal("0.00")
    if is_walk_in_customer(customer):
        return Decimal("0.00"), Decimal("0.00")

    settings = get_loyalty_settings(db)
    if not settings or not settings.get("enabled"):
        return Decimal("0.00"), Decimal("0.00")

    rate = Decimal(str(settings.get("redemption_rate", 0) or 0))
    if rate <= 0:
        return Decimal("0.00"), Decimal("0.00")

    available = Decimal(str(customer.loyalty_points or 0))
    if available <= 0:
        return Decimal("0.00"), Decimal("0.00")

    points = min(requested, available)
    if points <= 0:
        return Decimal("0.00"), Decimal("0.00")

    cap = max(Decimal("0.00"), Decimal(str(max_discountable_amount or 0)))
    if cap <= 0:
        return Decimal("0.00"), Decimal("0.00")

    discount = (points * rate).quantize(Decimal("0.01"))
    if discount > cap:
        # Reduce points to fit the remaining payable amount.
        points = (cap / rate).quantize(Decimal("0.01"))
        discount = (points * rate).quantize(Decimal("0.01"))
        if discount > cap:
            discount = cap.quantize(Decimal("0.01"))

    if points <= 0 or discount <= 0:
        return Decimal("0.00"), Decimal("0.00")

    return points.quantize(Decimal("0.01")), discount.quantize(Decimal("0.01"))


def redeem_customer_points(
    db: Session,
    customer_id: int,
    points: Decimal,
    invoice_id: int | None = None,
) -> bool:
    """Deduct redeemed points from the customer's balance. Caller commits."""
    try:
        amount = Decimal(str(points or 0))
    except Exception:
        return False
    if amount <= 0:
        return False

    customer = lock_one(db, Customer, customer_id, id_column=Customer.customer_id)
    if not customer:
        return False
    if is_walk_in_customer(customer):
        return False

    current = Decimal(str(customer.loyalty_points or 0))
    if amount > current:
        amount = current
    if amount <= 0:
        return False

    customer.loyalty_points = (current - amount).quantize(Decimal("0.01"))
    db.add(customer)
    db.add(
        LoyaltyLedgerEntry(
            customer_id=customer.customer_id,
            invoice_id=invoice_id,
            entry_type="redeem",
            points=-amount.quantize(Decimal("0.01")),
            balance_after=Decimal(str(customer.loyalty_points or 0)).quantize(Decimal("0.01")),
            note="points redeemed",
        )
    )
    return True


def reverse_invoice_loyalty(db: Session, invoice) -> None:
    """Undo a voided invoice's loyalty effects. Caller commits.

    Mirrors `update_customer_loyalty` + `redeem_customer_points` from the
    ledger: earned points are clawed back, redeemed points are refunded,
    the visit and lifetime spend the sale added come off, and the tier is
    recomputed from the corrected visit count. Idempotent per invoice via
    the `void_reversal` ledger entry; the balance never goes below zero
    (points already spent elsewhere stay spent, and the clamp is what the
    ledger's `balance_after` records).
    """
    customer = lock_one(db, Customer, invoice.customer_id, id_column=Customer.customer_id)
    if customer is None:
        return
    # Nothing was accrued on the anonymous row, so nothing may be reversed
    # from it either.
    if is_walk_in_customer(customer):
        return

    already = (
        db.query(LoyaltyLedgerEntry.id)
        .filter(
            LoyaltyLedgerEntry.invoice_id == invoice.id,
            LoyaltyLedgerEntry.entry_type == "void_reversal",
        )
        .first()
    )
    if already is not None:
        return

    entries = (
        db.query(LoyaltyLedgerEntry)
        .filter(LoyaltyLedgerEntry.invoice_id == invoice.id)
        .all()
    )
    earned = sum(
        (Decimal(str(e.points or 0)) for e in entries if e.entry_type == "earn"),
        Decimal("0.00"),
    )
    redeemed = sum(
        (-Decimal(str(e.points or 0)) for e in entries if e.entry_type == "redeem"),
        Decimal("0.00"),
    )

    current = Decimal(str(customer.loyalty_points or 0))
    new_balance = max(Decimal("0.00"), current + redeemed - earned).quantize(Decimal("0.01"))
    customer.loyalty_points = new_balance
    customer.visits_count = max(0, int(customer.visits_count or 0) - 1)
    customer.lifetime_spend = max(
        Decimal("0.00"),
        Decimal(str(customer.lifetime_spend or 0)) - Decimal(str(invoice.total_amount or 0)),
    )
    db.add(customer)
    db.add(
        LoyaltyLedgerEntry(
            customer_id=customer.customer_id,
            invoice_id=invoice.id,
            entry_type="void_reversal",
            points=(new_balance - current).quantize(Decimal("0.01")),
            balance_after=new_balance,
            note="invoice void reversal",
        )
    )
    refresh_customer_tier(db, customer)


def reverse_partial_invoice_loyalty(
    db: Session,
    invoice,
    *,
    fraction_returned: Decimal,
    refund_total: Decimal,
    request_id: int,
) -> None:
    """Proportional loyalty reversal for a partial return. Caller commits.

    `fraction_returned` is this return's share of the ORIGINAL invoice
    subtotal, so sequential partial returns claw back exactly the earned
    slice each time — never more than was earned. Redeemed points come
    back by the same slice; balance is clamped at zero.
    """
    fraction = Decimal(str(fraction_returned or 0))
    if fraction <= 0:
        return
    customer = lock_one(db, Customer, invoice.customer_id, id_column=Customer.customer_id)
    if customer is None:
        return
    if is_walk_in_customer(customer):
        return

    entries = (
        db.query(LoyaltyLedgerEntry)
        .filter(LoyaltyLedgerEntry.invoice_id == invoice.id)
        .all()
    )
    earned = sum(
        (Decimal(str(e.points or 0)) for e in entries if e.entry_type == "earn"),
        Decimal("0.00"),
    )
    redeemed = sum(
        (-Decimal(str(e.points or 0)) for e in entries if e.entry_type == "redeem"),
        Decimal("0.00"),
    )

    current = Decimal(str(customer.loyalty_points or 0))
    delta = (redeemed - earned) * fraction
    new_balance = max(Decimal("0.00"), current + delta).quantize(Decimal("0.01"))
    customer.loyalty_points = new_balance
    customer.lifetime_spend = max(
        Decimal("0.00"),
        Decimal(str(customer.lifetime_spend or 0)) - Decimal(str(refund_total or 0)),
    )
    db.add(customer)
    db.add(
        LoyaltyLedgerEntry(
            customer_id=customer.customer_id,
            invoice_id=invoice.id,
            entry_type="return_reversal",
            points=(new_balance - current).quantize(Decimal("0.01")),
            balance_after=new_balance,
            note=f"partial return #{request_id}",
        )
    )
    refresh_customer_tier(db, customer)

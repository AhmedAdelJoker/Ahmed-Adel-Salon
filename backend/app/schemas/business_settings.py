from datetime import datetime
from decimal import Decimal
from typing import Any, List, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from pydantic.alias_generators import to_camel

from app.core.working_hours import WorkingHoursError, validate_working_hours


LOYALTY_DISCOUNT_MAX = 30
LOYALTY_POINTS_PER_EGP_MIN = 0.01
LOYALTY_POINTS_PER_EGP_MAX = 1.0
LOYALTY_REDEMPTION_MIN = 0.1
LOYALTY_REDEMPTION_MAX = 2.0
LOYALTY_EXPIRY_MONTHS_MAX = 60
LOYALTY_TIERS_MAX = 20
LOYALTY_TIER_NAME_MAX = 40

# Receipt preferences are stored as one JSON object so adding a preference does
# not require another column migration. Every reader must fill in missing keys
# from this baseline — an old row with NULL must not print a broken receipt.
DEFAULT_PRINT_SETTINGS: dict[str, Any] = {
    "paper_width": 80,
    "show_logo": True,
    "show_tax": True,
    "auto_print": False,
}


ADDRESS_PART_FIELDS = frozenset({
    "address_country",
    "address_city",
    "address_area",
    "address_street",
    "address_building",
    "address_details",
})


def compose_address(parts: dict[str, Any]) -> str:
    """Render the structured address into the single line legacy readers use.

    Street + building form one segment, then area/city/country/details, joined
    with the Arabic comma so the result reads naturally in both the RTL UI and
    the LTR receipt engine.
    """
    street = str(parts.get("address_street") or "").strip()
    building = str(parts.get("address_building") or "").strip()
    first = " ".join(part for part in (street, building) if part)
    segments = [first]
    for field in ("address_area", "address_city", "address_country", "address_details"):
        segments.append(str(parts.get(field) or "").strip())
    rendered = "، ".join(segment for segment in segments if segment)
    if len(rendered) > 500:
        raise ValueError("العنوان طويل جداً — قلّل التفاصيل")
    return rendered


def normalize_print_settings(value: Any) -> dict[str, Any]:
    """Validate/normalize persisted print preferences.

    Accepts both camelCase (React) and snake_case (storage); rejects widths
    other than the two thermal paper sizes the receipt engine supports.
    """
    if value is None:
        return dict(DEFAULT_PRINT_SETTINGS)
    if not isinstance(value, dict):
        raise ValueError("إعدادات الطباعة يجب أن تكون كائناً")

    result = dict(DEFAULT_PRINT_SETTINGS)
    raw_width = value.get("paper_width", value.get("paperWidth", result["paper_width"]))
    try:
        width = int(raw_width)
    except (TypeError, ValueError) as exc:
        raise ValueError("عرض الورق يجب أن يكون 58 أو 80 ملم") from exc
    if width not in (58, 80):
        raise ValueError("عرض الورق يجب أن يكون 58 أو 80 ملم")
    result["paper_width"] = width

    for key in ("show_logo", "show_tax", "auto_print"):
        camel = "".join(part.capitalize() if i else part for i, part in enumerate(key.split("_")))
        raw = value.get(key, value.get(camel, result[key]))
        if isinstance(raw, str):
            raw = raw.strip().lower() == "true"
        result[key] = bool(raw)
    return result


def _coerce_loyalty_number(value: Any, field: str) -> float:
    if isinstance(value, bool) or value is None:
        raise ValueError(f"إعدادات الولاء: {field} يجب أن يكون رقماً")
    try:
        number = float(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"إعدادات الولاء: {field} يجب أن يكون رقماً") from exc
    if not number == number or number in (float("inf"), float("-inf")):
        raise ValueError(f"إعدادات الولاء: {field} يجب أن يكون رقماً صالحاً")
    return number


def validate_loyalty_settings(value: dict[str, Any]) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise ValueError("إعدادات الولاء يجب أن تكون كائناً")

    enabled_raw = value.get("enabled")
    if isinstance(enabled_raw, bool):
        enabled = enabled_raw
    elif isinstance(enabled_raw, str):
        enabled = enabled_raw.strip().lower() == "true"
    else:
        enabled = bool(enabled_raw)

    points_per_egp = _coerce_loyalty_number(
        value.get("points_per_egp", value.get("pointsPerEgp", 0.1)),
        "معدل الاكتساب",
    )
    redemption_rate = _coerce_loyalty_number(
        value.get("redemption_rate", value.get("redemptionRate", 0.5)),
        "قيمة الاستبدال",
    )
    expiry_raw = value.get("points_expiry_months", value.get("pointsExpiryMonths", 0))
    expiry_months = _coerce_loyalty_number(expiry_raw, "صلاحية النقاط")
    if not expiry_months.is_integer():
        raise ValueError("إعدادات الولاء: صلاحية النقاط يجب أن تكون عدداً صحيحاً بالأشهر")
    expiry_months = int(expiry_months)

    if not LOYALTY_POINTS_PER_EGP_MIN <= points_per_egp <= LOYALTY_POINTS_PER_EGP_MAX:
        raise ValueError(
            f"معدل الاكتساب يجب أن يكون بين {LOYALTY_POINTS_PER_EGP_MIN} و {LOYALTY_POINTS_PER_EGP_MAX} نقطة لكل جنيه"
        )
    if not LOYALTY_REDEMPTION_MIN <= redemption_rate <= LOYALTY_REDEMPTION_MAX:
        raise ValueError(
            f"قيمة الاستبدال يجب أن تكون بين {LOYALTY_REDEMPTION_MIN} و {LOYALTY_REDEMPTION_MAX} جنيه لكل نقطة"
        )
    if not 0 <= expiry_months <= LOYALTY_EXPIRY_MONTHS_MAX:
        raise ValueError(f"صلاحية النقاط يجب أن تكون بين 0 و {LOYALTY_EXPIRY_MONTHS_MAX} شهراً")

    raw_tiers = value.get("tiers", [])
    if not isinstance(raw_tiers, list):
        raise ValueError("إعدادات الولاء: المستويات يجب أن تكون قائمة")
    if not raw_tiers:
        raise ValueError("أضف مستوى عضوية واحداً على الأقل")
    if len(raw_tiers) > LOYALTY_TIERS_MAX:
        raise ValueError(f"الحد الأقصى للمستويات هو {LOYALTY_TIERS_MAX}")

    seen_names: set[str] = set()
    prev_visits = -1
    tiers: list[dict[str, Any]] = []
    for tier in raw_tiers:
        if not isinstance(tier, dict):
            raise ValueError("إعدادات الولاء: كل مستوى يجب أن يكون كائناً")

        name = str(tier.get("name", "")).strip()
        if not name:
            raise ValueError("أدخل اسماً لكل مستوى")
        if len(name) > LOYALTY_TIER_NAME_MAX:
            raise ValueError(f"اسم المستوى «{name[:20]}» طويل جداً (الحد {LOYALTY_TIER_NAME_MAX})")
        if name in seen_names:
            raise ValueError(f"يوجد مستويان بنفس الاسم: «{name}»")
        seen_names.add(name)

        min_visits = _coerce_loyalty_number(
            tier.get("min_visits", tier.get("minVisits", 0)),
            f"زيارات «{name}»",
        )
        if not min_visits.is_integer() or min_visits < 0:
            raise ValueError(f"الزيارات المطلوبة لـ «{name}» يجب أن تكون رقماً صحيحاً غير سالب")
        min_visits = int(min_visits)
        if min_visits <= prev_visits:
            raise ValueError(
                f"زيارات المستويات يجب أن تتزايد: «{name}» ({min_visits}) يجب أن تكون أكبر من {prev_visits}"
            )
        prev_visits = min_visits

        discount = _coerce_loyalty_number(
            tier.get("discount_percent", tier.get("discountPercent", 0)),
            f"خصم «{name}»",
        )
        if not 0 <= discount <= LOYALTY_DISCOUNT_MAX:
            raise ValueError(f"نسبة خصم «{name}» يجب أن تكون بين 0 و {LOYALTY_DISCOUNT_MAX}%")

        color = str(tier.get("color", "bg-accent") or "bg-accent").strip()
        if len(color) > 64:
            color = "bg-accent"

        tiers.append(
            {
                "name": name,
                "min_visits": min_visits,
                "discount_percent": float(discount),
                "color": color,
            }
        )

    return {
        "enabled": enabled,
        "points_per_egp": float(points_per_egp),
        "redemption_rate": float(redemption_rate),
        "points_expiry_months": expiry_months,
        "tiers": tiers,
    }


class BusinessSettingsBase(BaseModel):
    salon_name: str = Field(..., min_length=1, max_length=255)
    legal_name: Optional[str] = Field(default=None, max_length=255)
    tax_id: Optional[str] = Field(default=None, max_length=100)
    business_email: Optional[str] = Field(default=None, max_length=255)
    shop_phone: Optional[str] = Field(default=None, max_length=30)
    shop_whatsapp: Optional[str] = Field(default=None, max_length=30)
    address: Optional[str] = Field(default=None, max_length=500)
    receipt_footer: Optional[str] = None
    currency: str = Field(default="EGP", max_length=10)


class BusinessSettingsCreate(BusinessSettingsBase):
    pass


class BusinessSettingsUpdate(BaseModel):
    """
    Accepts both camelCase (from the React frontend) and snake_case.
    Example: landingHeroTitle  →  landing_hero_title on the model.
    """

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,   # also accept snake_case
    )

    salon_name: Optional[str] = Field(default=None, min_length=1, max_length=255)
    legal_name: Optional[str] = Field(default=None, max_length=255)
    tax_id: Optional[str] = Field(default=None, max_length=100)
    business_email: Optional[str] = Field(default=None, max_length=255)
    shop_phone: Optional[str] = Field(default=None, max_length=30)
    shop_whatsapp: Optional[str] = Field(default=None, max_length=30)
    address: Optional[str] = Field(default=None, max_length=500)
    address_country: Optional[str] = Field(default=None, max_length=100)
    address_city: Optional[str] = Field(default=None, max_length=100)
    address_area: Optional[str] = Field(default=None, max_length=100)
    address_street: Optional[str] = Field(default=None, max_length=200)
    address_building: Optional[str] = Field(default=None, max_length=50)
    address_details: Optional[str] = Field(default=None, max_length=500)
    logo_url: Optional[str] = Field(default=None, max_length=500)
    google_maps_url: Optional[str] = Field(default=None, max_length=1000)
    receipt_footer: Optional[str] = Field(default=None, max_length=500)
    currency: Optional[str] = Field(default=None, max_length=10)
    working_hours: Optional[dict[str, Any]] = None

    # Landing page copy
    landing_hero_title: Optional[str] = None
    landing_hero_subtitle: Optional[str] = None
    landing_about_title: Optional[str] = None
    landing_about_content: Optional[str] = None
    landing_hero_badge: Optional[str] = None
    landing_services_eyebrow: Optional[str] = None
    landing_services_title: Optional[str] = None
    landing_services_subtitle: Optional[str] = None
    landing_portfolio_eyebrow: Optional[str] = None
    landing_portfolio_title: Optional[str] = None
    landing_booking_eyebrow: Optional[str] = None
    landing_booking_title: Optional[str] = None
    landing_booking_subtitle: Optional[str] = None
    landing_location_eyebrow: Optional[str] = None
    landing_location_title: Optional[str] = None
    landing_location_description: Optional[str] = None
    landing_location_open_label: Optional[str] = None
    landing_location_closed_label: Optional[str] = None
    landing_location_status_text: Optional[str] = None
    landing_contact_eyebrow: Optional[str] = None
    landing_contact_title: Optional[str] = None
    landing_contact_subtitle: Optional[str] = None
    landing_quick_actions_eyebrow: Optional[str] = None
    landing_quick_actions_title: Optional[str] = None
    landing_quick_actions_subtitle: Optional[str] = None
    landing_final_title: Optional[str] = None
    landing_final_subtitle: Optional[str] = None
    landing_final_button_label: Optional[str] = None
    landing_hero_highlight_title: Optional[str] = None
    landing_hero_highlight_subtitle: Optional[str] = None
    landing_hero_highlight_badge: Optional[str] = None
    landing_public_header_badge: Optional[str] = None
    landing_testimonials_eyebrow: Optional[str] = None
    landing_testimonials_title: Optional[str] = None
    landing_testimonials_subtitle: Optional[str] = None
    landing_cover_image_url: Optional[str] = None
    landing_hero_video_url: Optional[str] = None
    landing_video_poster_url: Optional[str] = None
    landing_video_autoplay: Optional[bool] = None
    landing_video_muted: Optional[bool] = None
    landing_motion_enabled: Optional[bool] = None
    landing_theme_id: Optional[str] = None
    landing_show_staff: Optional[bool] = None
    landing_show_staff_bio: Optional[bool] = None

    # JSON arrays
    landing_stats: Optional[List[Any]] = None
    landing_features: Optional[List[Any]] = None
    landing_trust_badges: Optional[List[Any]] = None
    landing_testimonials: Optional[List[Any]] = None
    landing_portfolio: Optional[List[Any]] = None

    # Social links
    social_facebook: Optional[str] = None
    social_instagram: Optional[str] = None
    social_tiktok: Optional[str] = None
    social_youtube: Optional[str] = None
    loyalty_settings: Optional[dict[str, Any]] = None
    print_settings: Optional[dict[str, Any]] = None
    monthly_revenue_target: Optional[float] = Field(default=None, ge=0)

    # VAT percentage on invoices, 0–100. 0 disables the tax line entirely —
    # the POS hides it and the invoice endpoint adds nothing.
    tax_rate: Optional[Decimal] = Field(default=None, ge=0, le=100)

    # NOTE: `public_site_snapshot` is deliberately NOT an update field — the
    # published snapshot may only be written by POST /publish-site (audited),
    # never injected through the generic settings PUT.
    # Optimistic concurrency: the version the client last read.
    expected_version: Optional[int] = Field(default=None, ge=1)
    # Optional safe merge: non-conflicting fields can be applied; conflicting
    # fields are returned and left untouched instead of silently clobbering.
    merge: Optional[bool] = None
    base_values: Optional[dict[str, Any]] = None

    @field_validator("working_hours")
    @classmethod
    def _check_working_hours(cls, value: Optional[dict[str, Any]]):
        if value is None:
            return None
        try:
            return validate_working_hours(value)
        except WorkingHoursError as exc:
            raise ValueError(str(exc)) from exc

    @field_validator("loyalty_settings")
    @classmethod
    def _check_loyalty_settings(cls, value: Optional[dict[str, Any]]):
        if value is None:
            return None
        return validate_loyalty_settings(value)

    @field_validator("print_settings")
    @classmethod
    def _check_print_settings(cls, value: Optional[dict[str, Any]]):
        if value is None:
            return None
        return normalize_print_settings(value)

    @model_validator(mode="after")
    def _sync_structured_address(self):
        # Only recompose when the structured editor actually sent a part. A
        # plain `address` update keeps working for older clients and integrations.
        if ADDRESS_PART_FIELDS.intersection(self.model_fields_set):
            parts = {field: getattr(self, field) for field in ADDRESS_PART_FIELDS}
            self.address = compose_address(parts) or None
        return self



class _SettingsControlFields(BaseModel):
    """Optimistic-locking control fields shared by every settings write."""

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
    )

    expected_version: Optional[int] = Field(default=None, ge=1)
    merge: Optional[bool] = None
    base_values: Optional[dict[str, Any]] = None


class ShopSettingsUpdate(_SettingsControlFields):
    """PATCH /business-settings/shop — identity, address, tax, receipt, print."""

    salon_name: Optional[str] = Field(default=None, min_length=1, max_length=255)
    legal_name: Optional[str] = Field(default=None, max_length=255)
    tax_id: Optional[str] = Field(default=None, max_length=100)
    business_email: Optional[str] = Field(default=None, max_length=255)
    shop_phone: Optional[str] = Field(default=None, max_length=30)
    shop_whatsapp: Optional[str] = Field(default=None, max_length=30)
    address: Optional[str] = Field(default=None, max_length=500)
    address_country: Optional[str] = Field(default=None, max_length=100)
    address_city: Optional[str] = Field(default=None, max_length=100)
    address_area: Optional[str] = Field(default=None, max_length=100)
    address_street: Optional[str] = Field(default=None, max_length=200)
    address_building: Optional[str] = Field(default=None, max_length=50)
    address_details: Optional[str] = Field(default=None, max_length=500)
    logo_url: Optional[str] = Field(default=None, max_length=500)
    google_maps_url: Optional[str] = Field(default=None, max_length=1000)
    receipt_footer: Optional[str] = Field(default=None, max_length=500)
    currency: Optional[str] = Field(default=None, max_length=10)
    tax_rate: Optional[Decimal] = Field(default=None, ge=0, le=100)
    print_settings: Optional[dict[str, Any]] = None

    @field_validator("print_settings")
    @classmethod
    def _check_print_settings(cls, value: Optional[dict[str, Any]]):
        if value is None:
            return None
        return normalize_print_settings(value)

    @model_validator(mode="after")
    def _sync_structured_address(self):
        # Only recompose when the structured editor actually sent a part. A
        # plain `address` update keeps working for older clients and integrations.
        if ADDRESS_PART_FIELDS.intersection(self.model_fields_set):
            parts = {field: getattr(self, field) for field in ADDRESS_PART_FIELDS}
            self.address = compose_address(parts) or None
        return self



class WorkingHoursSettingsUpdate(_SettingsControlFields):
    """PATCH /business-settings/working-hours — schedule only (managers too)."""

    working_hours: Optional[dict[str, Any]] = None

    @field_validator("working_hours")
    @classmethod
    def _check_working_hours(cls, value: Optional[dict[str, Any]]):
        if value is None:
            return None
        try:
            return validate_working_hours(value)
        except WorkingHoursError as exc:
            raise ValueError(str(exc)) from exc


class LandingSettingsUpdate(_SettingsControlFields):
    """PATCH /business-settings/landing — public-site copy, media flags, socials."""

    landing_hero_title: Optional[str] = None
    landing_hero_subtitle: Optional[str] = None
    landing_about_title: Optional[str] = None
    landing_about_content: Optional[str] = None
    landing_hero_badge: Optional[str] = None
    landing_services_eyebrow: Optional[str] = None
    landing_services_title: Optional[str] = None
    landing_services_subtitle: Optional[str] = None
    landing_portfolio_eyebrow: Optional[str] = None
    landing_portfolio_title: Optional[str] = None
    landing_booking_eyebrow: Optional[str] = None
    landing_booking_title: Optional[str] = None
    landing_booking_subtitle: Optional[str] = None
    landing_location_eyebrow: Optional[str] = None
    landing_location_title: Optional[str] = None
    landing_location_description: Optional[str] = None
    landing_location_open_label: Optional[str] = None
    landing_location_closed_label: Optional[str] = None
    landing_location_status_text: Optional[str] = None
    landing_contact_eyebrow: Optional[str] = None
    landing_contact_title: Optional[str] = None
    landing_contact_subtitle: Optional[str] = None
    landing_quick_actions_eyebrow: Optional[str] = None
    landing_quick_actions_title: Optional[str] = None
    landing_quick_actions_subtitle: Optional[str] = None
    landing_final_title: Optional[str] = None
    landing_final_subtitle: Optional[str] = None
    landing_final_button_label: Optional[str] = None
    landing_hero_highlight_title: Optional[str] = None
    landing_hero_highlight_subtitle: Optional[str] = None
    landing_hero_highlight_badge: Optional[str] = None
    landing_public_header_badge: Optional[str] = None
    landing_testimonials_eyebrow: Optional[str] = None
    landing_testimonials_title: Optional[str] = None
    landing_testimonials_subtitle: Optional[str] = None
    landing_cover_image_url: Optional[str] = None
    landing_hero_video_url: Optional[str] = None
    landing_video_poster_url: Optional[str] = None
    landing_video_autoplay: Optional[bool] = None
    landing_video_muted: Optional[bool] = None
    landing_motion_enabled: Optional[bool] = None
    landing_theme_id: Optional[str] = None
    landing_show_staff: Optional[bool] = None
    landing_show_staff_bio: Optional[bool] = None
    landing_stats: Optional[List[Any]] = None
    landing_features: Optional[List[Any]] = None
    landing_trust_badges: Optional[List[Any]] = None
    landing_testimonials: Optional[List[Any]] = None
    landing_portfolio: Optional[List[Any]] = None
    social_facebook: Optional[str] = None
    social_instagram: Optional[str] = None
    social_tiktok: Optional[str] = None
    social_youtube: Optional[str] = None


class LoyaltySettingsUpdate(_SettingsControlFields):
    """PATCH /business-settings/loyalty — points economy configuration."""

    loyalty_settings: Optional[dict[str, Any]] = None

    @field_validator("loyalty_settings")
    @classmethod
    def _check_loyalty_settings(cls, value: Optional[dict[str, Any]]):
        if value is None:
            return None
        return validate_loyalty_settings(value)


class FinancialSettingsUpdate(_SettingsControlFields):
    """PATCH /business-settings/financial — owner financial references."""

    monthly_revenue_target: Optional[float] = Field(default=None, ge=0)

class BusinessSettingsRead(BaseModel):
    """
    Returns camelCase keys to the React frontend.
    """

    model_config = ConfigDict(
        from_attributes=True,
        alias_generator=to_camel,
        populate_by_name=True,
    )

    id: int
    salon_name: str
    legal_name: Optional[str] = None
    tax_id: Optional[str] = None
    business_email: Optional[str] = None
    shop_phone: Optional[str] = None
    shop_whatsapp: Optional[str] = None
    address: Optional[str] = None
    address_country: Optional[str] = None
    address_city: Optional[str] = None
    address_area: Optional[str] = None
    address_street: Optional[str] = None
    address_building: Optional[str] = None
    address_details: Optional[str] = None
    logo_url: Optional[str] = None
    google_maps_url: Optional[str] = None
    receipt_footer: Optional[str] = None
    currency: str = "EGP"
    public_slug: Optional[str] = None
    working_hours: Optional[dict[str, Any]] = None

    # Landing page copy
    landing_hero_title: Optional[str] = None
    landing_hero_subtitle: Optional[str] = None
    landing_about_title: Optional[str] = None
    landing_about_content: Optional[str] = None
    landing_hero_badge: Optional[str] = None
    landing_services_eyebrow: Optional[str] = None
    landing_services_title: Optional[str] = None
    landing_services_subtitle: Optional[str] = None
    landing_portfolio_eyebrow: Optional[str] = None
    landing_portfolio_title: Optional[str] = None
    landing_booking_eyebrow: Optional[str] = None
    landing_booking_title: Optional[str] = None
    landing_booking_subtitle: Optional[str] = None
    landing_location_eyebrow: Optional[str] = None
    landing_location_title: Optional[str] = None
    landing_location_description: Optional[str] = None
    landing_location_open_label: Optional[str] = None
    landing_location_closed_label: Optional[str] = None
    landing_location_status_text: Optional[str] = None
    landing_contact_eyebrow: Optional[str] = None
    landing_contact_title: Optional[str] = None
    landing_contact_subtitle: Optional[str] = None
    landing_quick_actions_eyebrow: Optional[str] = None
    landing_quick_actions_title: Optional[str] = None
    landing_quick_actions_subtitle: Optional[str] = None
    landing_final_title: Optional[str] = None
    landing_final_subtitle: Optional[str] = None
    landing_final_button_label: Optional[str] = None
    landing_hero_highlight_title: Optional[str] = None
    landing_hero_highlight_subtitle: Optional[str] = None
    landing_hero_highlight_badge: Optional[str] = None
    landing_public_header_badge: Optional[str] = None
    landing_testimonials_eyebrow: Optional[str] = None
    landing_testimonials_title: Optional[str] = None
    landing_testimonials_subtitle: Optional[str] = None
    landing_cover_image_url: Optional[str] = None
    landing_hero_video_url: Optional[str] = None
    landing_video_poster_url: Optional[str] = None
    landing_video_autoplay: Optional[bool] = None
    landing_video_muted: Optional[bool] = None
    landing_motion_enabled: Optional[bool] = None
    landing_theme_id: Optional[str] = None
    landing_show_staff: Optional[bool] = True
    landing_show_staff_bio: Optional[bool] = True

    # JSON arrays
    landing_stats: Optional[List[Any]] = None
    landing_features: Optional[List[Any]] = None
    landing_trust_badges: Optional[List[Any]] = None
    landing_testimonials: Optional[List[Any]] = None
    landing_portfolio: Optional[List[Any]] = None

    # Social links
    social_facebook: Optional[str] = None
    social_instagram: Optional[str] = None
    social_tiktok: Optional[str] = None
    social_youtube: Optional[str] = None
    loyalty_settings: Optional[dict[str, Any]] = None
    print_settings: Optional[dict[str, Any]] = None
    monthly_revenue_target: float = 500000

    # The discount a cashier may apply without a manager's approval. The POS
    # needs these to tell the cashier what the limit is BEFORE the server
    # refuses the invoice — the rule itself lives in `app.core.pos`.
    cashier_discount_limit_type: Optional[str] = None
    cashier_discount_limit_value: Optional[float] = None

    # VAT percentage on invoices (0–100), so the POS shows the same tax line
    # the invoice endpoint will compute. camelCase alias: taxRate.
    tax_rate: Decimal = Decimal("0")

    # Snapshot
    public_site_snapshot: Optional[dict[str, Any]] = None
    public_site_published_at: Optional[datetime] = None

    # Concurrency + publish state
    version: int = 1
    public_site_published_version: Optional[int] = None
    public_site_stale: bool = False

    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None
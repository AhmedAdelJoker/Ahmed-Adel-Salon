from datetime import datetime
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import CheckConstraint, Column, Integer, String, Text, DateTime, Numeric, Boolean, JSON
from sqlalchemy.sql import func

from app.db.base_class import Base


class BusinessSettings(Base):
    __tablename__ = "business_settings"

    # Singleton enforced by the database, not by convention: every reader
    # does `.first()`, so a stray second row would make settings behavior
    # depend on storage order. All creation sites pin id=1 explicitly.
    __table_args__ = (
        CheckConstraint("id = 1", name="ck_business_settings_singleton"),
    )

    id = Column(Integer, primary_key=True, index=True)
    salon_name = Column(String(255), nullable=False, default="SalonPro")
    legal_name = Column(String(255), nullable=True)
    tax_id = Column(String(100), nullable=True)
    business_email = Column(String(255), nullable=True)
    shop_phone = Column(String(30), nullable=True)
    shop_whatsapp = Column(String(30), nullable=True)
    address = Column(String(500), nullable=True)
    # Structured address. `address` remains the materialised one-line value
    # consumed by receipts, the public catalog and exports; these parts are the
    # editable source of truth for the owner UI.
    address_country = Column(String(100), nullable=True)
    address_city = Column(String(100), nullable=True)
    address_area = Column(String(100), nullable=True)
    address_street = Column(String(200), nullable=True)
    address_building = Column(String(50), nullable=True)
    address_details = Column(String(500), nullable=True)
    logo_url = Column(String(500), nullable=True)
    google_maps_url = Column(String(1000), nullable=True)
    receipt_footer = Column(Text, nullable=True)
    currency = Column(String(10), nullable=False, default="EGP")
    public_slug = Column(String(255), nullable=True)

    cashier_discount_limit_type = Column(String(20), nullable=False, default="percent")
    cashier_discount_limit_value = Column(Numeric(10, 2), nullable=False, default=10)
    manager_discount_limit_type = Column(String(20), nullable=False, default="percent")
    manager_discount_limit_value = Column(Numeric(10, 2), nullable=False, default=50)

    allow_cash = Column(Boolean, nullable=False, default=True)
    allow_vodafone_cash = Column(Boolean, nullable=False, default=True)
    allow_instapay = Column(Boolean, nullable=False, default=True)
    allow_bank_card = Column(Boolean, nullable=False, default=True)
    # VAT percentage applied to invoices, e.g. 5 (means 5%). 0 disables tax.
    tax_rate = Column(Numeric(5, 2), nullable=False, default=0, server_default="0")
    # Service charge mirror (financial_rules.serviceChargeRate/Taxable),
    # synced on every rules save so the POS — whose cashiers cannot read
    # the owner-only rules endpoint — can price the charge line itself.
    service_charge_rate = Column(Numeric(5, 2), nullable=False, default=0, server_default="0")
    service_charge_taxable = Column(Boolean, nullable=False, default=False, server_default="0")
    working_hours = Column(JSON, nullable=True)
    # Attendance policy. These two used to be hardcoded in barber_presence.py
    # (15 minutes / 0.5 EGP) while the UI's settings dialog exposed an editable
    # "late threshold" field that was silently dropped — the dialog promised a
    # control the backend never had. Persisting them here makes the dialog and
    # the engine agree, and lets GET /barber-presence/working-hours hand both
    # constants to the frontend so payroll maths uses the same numbers.
    late_threshold_minutes = Column(Integer, nullable=False, default=15, server_default="15")
    late_penalty_per_minute = Column(Numeric(10, 2), nullable=False, default=0.5, server_default="0.5")
    # Master switch for automatic late-arrival penalties. Some salons prefer to
    # track lateness without deducting; with this false the punch engine still
    # records is_late/late_minutes, it just skips the AttendancePenalty row.
    auto_penalty_enabled = Column(Boolean, nullable=False, default=True, server_default="1")
    # 4-digit PIN authorising a penalty waiver. Stored as a hash; never echoed
    # back in any response. An unset PIN disables waivers entirely.
    penalty_cancel_pin_hash = Column(String(255), nullable=True)
    shift_auto_close_grace_period = Column(Integer, nullable=False, default=30)  # Minutes after closing time before auto-close
    landing_hero_title = Column(String(500), nullable=True)
    landing_hero_subtitle = Column(Text, nullable=True)
    landing_about_title = Column(String(500), nullable=True)
    landing_about_content = Column(Text, nullable=True)
    landing_hero_badge = Column(String(255), nullable=True)
    landing_services_eyebrow = Column(String(255), nullable=True)
    landing_services_title = Column(String(500), nullable=True)
    landing_services_subtitle = Column(Text, nullable=True)
    landing_portfolio_eyebrow = Column(String(255), nullable=True)
    landing_portfolio_title = Column(String(500), nullable=True)
    landing_booking_eyebrow = Column(String(255), nullable=True)
    landing_booking_title = Column(String(500), nullable=True)
    landing_booking_subtitle = Column(Text, nullable=True)
    landing_location_eyebrow = Column(String(255), nullable=True)
    landing_location_title = Column(String(500), nullable=True)
    landing_location_description = Column(Text, nullable=True)
    landing_location_open_label = Column(String(255), nullable=True)
    landing_location_closed_label = Column(String(255), nullable=True)
    landing_location_status_text = Column(String(500), nullable=True)
    landing_contact_eyebrow = Column(String(255), nullable=True)
    landing_contact_title = Column(String(500), nullable=True)
    landing_contact_subtitle = Column(Text, nullable=True)
    landing_quick_actions_eyebrow = Column(String(255), nullable=True)
    landing_quick_actions_title = Column(String(500), nullable=True)
    landing_quick_actions_subtitle = Column(Text, nullable=True)
    landing_final_title = Column(String(500), nullable=True)
    landing_final_subtitle = Column(Text, nullable=True)
    landing_final_button_label = Column(String(255), nullable=True)
    landing_hero_highlight_title = Column(String(255), nullable=True)
    landing_hero_highlight_subtitle = Column(String(500), nullable=True)
    landing_hero_highlight_badge = Column(String(255), nullable=True)
    landing_public_header_badge = Column(String(255), nullable=True)
    landing_testimonials_eyebrow = Column(String(255), nullable=True)
    landing_testimonials_title = Column(String(500), nullable=True)
    landing_testimonials_subtitle = Column(Text, nullable=True)
    landing_cover_image_url = Column(String(500), nullable=True)
    # Hero video. The poster is separate from the clip on purpose: it is what
    # renders before the video is ready, and the permanent fallback when the
    # clip is unsupported, blocked from autoplay, or suppressed because the
    # visitor asked for reduced motion. Browsers refuse autoplay on an unmuted
    # clip, hence the muted default — the clip is decoration, never content.
    landing_hero_video_url = Column(String(500), nullable=True)
    landing_video_poster_url = Column(String(500), nullable=True)
    landing_video_autoplay = Column(Boolean, nullable=True, default=True, server_default="1")
    landing_video_muted = Column(Boolean, nullable=True, default=True, server_default="1")
    # Master switch for scroll-reveal and hover motion on the public site.
    landing_motion_enabled = Column(Boolean, nullable=True, default=True, server_default="1")
    landing_theme_id = Column(String(50), nullable=True, default="gold")
    landing_show_staff = Column(Boolean, nullable=True, default=True)
    landing_show_staff_bio = Column(Boolean, nullable=True, default=True)
    landing_stats = Column(JSON, nullable=True)
    landing_features = Column(JSON, nullable=True)
    landing_trust_badges = Column(JSON, nullable=True)
    landing_testimonials = Column(JSON, nullable=True)
    landing_portfolio = Column(JSON, nullable=True)
    social_facebook = Column(String(500), nullable=True)
    social_instagram = Column(String(500), nullable=True)
    social_tiktok = Column(String(500), nullable=True)
    social_youtube = Column(String(500), nullable=True)
    
    # Loyalty System Configuration
    loyalty_settings = Column(JSON, nullable=True) # {enabled: bool, tiers: [], points_per_egp: float, etc}
    # Persisted receipt preferences: paper_width (58|80), show_logo, show_tax,
    # auto_print. NULL means "use the documented defaults".
    print_settings = Column(JSON, nullable=True)

    # Monthly revenue target (EGP) shown on the owner financial dashboard
    monthly_revenue_target = Column(Numeric(12, 2), nullable=False, default=500000)
    
    public_site_snapshot = Column(JSON, nullable=True)
    public_site_published_at = Column(DateTime(timezone=True), nullable=True)
    # Settings revision counter. Bumped on every accepted write so concurrent
    # editors can detect a lost update instead of clobbering each other.
    version = Column(Integer, nullable=False, default=1, server_default="1")
    # Owner-edited financial policy. Stored with the rest of the salon's
    # settings so the engine and the UI read one transactional source instead
    # of a process-local JSON file. The runtime JSON remains a read-only
    # fallback for installations that have not been migrated yet.
    financial_rules = Column(JSON, nullable=True)
    # Which settings.version the public_site_snapshot was captured from.
    public_site_published_version = Column(Integer, nullable=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
        onupdate=func.now(),
    )
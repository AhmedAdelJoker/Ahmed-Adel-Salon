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
    cashier_discount_limit_value = Column(Numeric(10, 2), nullable=False, default=50, server_default="50")
    manager_discount_limit_type = Column(String(20), nullable=False, default="percent")
    manager_discount_limit_value = Column(Numeric(10, 2), nullable=False, default=50)

    allow_cash = Column(Boolean, nullable=False, default=True)
    allow_vodafone_cash = Column(Boolean, nullable=False, default=True)
    allow_instapay = Column(Boolean, nullable=False, default=True)
    allow_bank_card = Column(Boolean, nullable=False, default=True)
    # Owner default tender mirror (financial_rules.defaultPaymentMethod),
    # synced on every rules save so the till pre-selects it — cashiers
    # cannot read the owner-only rules endpoint.
    default_payment_method = Column(String(20), nullable=False, default="cash", server_default="cash")
    # VAT percentage applied to invoices, e.g. 5 (means 5%). 0 disables tax.
    tax_rate = Column(Numeric(5, 2), nullable=False, default=0, server_default="0")
    # Service charge mirror (financial_rules.serviceChargeRate/Taxable),
    # synced on every rules save so the POS — whose cashiers cannot read
    # the owner-only rules endpoint — can price the charge line itself.
    service_charge_rate = Column(Numeric(5, 2), nullable=False, default=0, server_default="0")
    service_charge_taxable = Column(Boolean, nullable=False, default=False, server_default="0")
    working_hours = Column(JSON, nullable=True)
    # How many services can run at once physically (chairs/stations). Null
    # keeps the old assumption: one station per active service provider.
    chairs_count = Column(Integer, nullable=True)
    # Saved service bundles for the booking dialog (validated by the API).
    appointment_templates = Column(JSON, nullable=True)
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
    # When true, HR tables mask salary columns for non-owner/admin roles
    # (F-10 privacy toggle). Storage-only: the backend never masks values
    # here — GET /employees already gates salaries by role, and the frontend
    # decides which viewer sees the masked cells.
    hide_salaries_in_hr = Column(Boolean, nullable=False, default=False, server_default="0")
    # 4-digit PIN authorising a penalty waiver. Stored as a hash; never echoed
    # back in any response. An unset PIN disables waivers entirely.
    penalty_cancel_pin_hash = Column(String(255), nullable=True)
    # Brute-force guard for the cancellation PIN: consecutive failures are
    # counted here and lock verification for a cooldown window (see the
    # penalties endpoints). Reset on success and on PIN change.
    penalty_pin_failed_attempts = Column(Integer, nullable=False, default=0, server_default="0")
    penalty_pin_locked_until = Column(DateTime(timezone=True), nullable=True)
    shift_auto_close_grace_period = Column(Integer, nullable=False, default=30)  # Minutes after closing time before auto-close
    # Public-site content (landing_*/social_*) lives in public_site_content
    # since pgsplit20261; the settings API merges both rows into one payload.
    
    # Loyalty System Configuration
    loyalty_settings = Column(JSON, nullable=True) # {enabled: bool, tiers: [], points_per_egp: float, etc}
    # Persisted receipt preferences: paper_width (58|80), show_logo, show_tax,
    # auto_print. NULL means "use the documented defaults".
    print_settings = Column(JSON, nullable=True)

    # Monthly revenue target (EGP) shown on the owner financial dashboard
    monthly_revenue_target = Column(Numeric(12, 2), nullable=False, default=500000)

    # Legacy-only fields merged from shop_settings (shopsingle20261): the
    # shop_settings table is gone and this row is the single source of truth.
    # `tax_enabled` is maintained from tax_rate on every canonical write.
    commercial_register = Column(String(100), nullable=True)
    currency_symbol = Column(String(10), nullable=False, default="ج.م", server_default="ج.م")
    default_language = Column(String(10), nullable=False, default="ar", server_default="ar")
    default_direction = Column(String(10), nullable=False, default="rtl", server_default="rtl")
    receipt_width = Column(String(20), nullable=False, default="80mm", server_default="80mm")
    discount_enabled = Column(Integer, nullable=False, default=1, server_default="1")
    allow_negative_cash = Column(Integer, nullable=False, default=0, server_default="0")
    max_upload_size_mb = Column(Integer, nullable=False, default=20, server_default="20")
    tax_enabled = Column(Integer, nullable=False, default=0, server_default="0")
    
    public_site_snapshot = Column(JSON, nullable=True)
    public_site_published_at = Column(DateTime(timezone=True), nullable=True)
    # Settings revision counter. Bumped on every accepted write so concurrent
    # editors can detect a lost update instead of clobbering each other.
    version = Column(Integer, nullable=False, default=1, server_default="1")
    # Dedicated optimistic-lock counter for the financial-rules document.
    # The shared `version` above bumps on EVERY settings section, which
    # made unrelated saves (working hours…) spuriously 409 the rules
    # page. Rules saves bump both counters; settings writes bump only
    # the shared one, so the two editors no longer invalidate each other.
    financial_rules_version = Column(Integer, nullable=False, default=1, server_default="1")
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
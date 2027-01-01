"""Merge the legacy shop_settings row into business_settings and drop it.

The shop_settings table was a mirrored copy of the canonical
business_settings identity fields plus a handful of legacy-only columns
(currency_symbol, default_language/direction, receipt_width,
discount_enabled, allow_negative_cash, max_upload_size_mb,
commercial_register, tax_enabled). Those columns now live on
business_settings; the legacy values are copied over, every reader/writer
already goes through the canonical row, and the table is dropped.

Revision ID: shopsingle20261
Revises: mergebr20262
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "shopsingle20261"
down_revision = "mergebr20262"
branch_labels = None
depends_on = None

_LEGACY_COLUMNS = {
    "commercial_register": lambda: sa.Column("commercial_register", sa.String(100), nullable=True),
    "currency_symbol": lambda: sa.Column(
        "currency_symbol", sa.String(10), nullable=False, server_default="ج.م"
    ),
    "default_language": lambda: sa.Column(
        "default_language", sa.String(10), nullable=False, server_default="ar"
    ),
    "default_direction": lambda: sa.Column(
        "default_direction", sa.String(10), nullable=False, server_default="rtl"
    ),
    "receipt_width": lambda: sa.Column(
        "receipt_width", sa.String(20), nullable=False, server_default="80mm"
    ),
    "discount_enabled": lambda: sa.Column(
        "discount_enabled", sa.Integer(), nullable=False, server_default="1"
    ),
    "allow_negative_cash": lambda: sa.Column(
        "allow_negative_cash", sa.Integer(), nullable=False, server_default="0"
    ),
    "max_upload_size_mb": lambda: sa.Column(
        "max_upload_size_mb", sa.Integer(), nullable=False, server_default="20"
    ),
    "tax_enabled": lambda: sa.Column(
        "tax_enabled", sa.Integer(), nullable=False, server_default="0"
    ),
}

# Legacy-only fields copied verbatim from the old shop row (tax_enabled is
# derived from the canonical tax_rate instead of trusting the mirror).
_COPY_FIELDS = [
    "commercial_register",
    "currency_symbol",
    "default_language",
    "default_direction",
    "receipt_width",
    "discount_enabled",
    "allow_negative_cash",
    "max_upload_size_mb",
]


def _bind():
    return op.get_bind()


def _table_exists(name):
    return name in inspect(_bind()).get_table_names()


def _columns(table):
    return {c["name"] for c in inspect(_bind()).get_columns(table)}


def upgrade():
    bind = _bind()
    if not _table_exists("business_settings"):
        return
    existing = _columns("business_settings")
    missing = [f for f in _LEGACY_COLUMNS if f not in existing]
    if missing:
        with op.batch_alter_table("business_settings") as batch_op:
            for field in missing:
                batch_op.add_column(_LEGACY_COLUMNS[field]())

    if _table_exists("shop_settings"):
        shop_cols = _columns("shop_settings")
        shop_row = (
            bind.execute(sa.text("SELECT * FROM shop_settings WHERE id = 1")).mappings().first()
            if "id" in shop_cols
            else None
        )
        business_exists = (
            bind.execute(sa.text("SELECT COUNT(*) FROM business_settings WHERE id = 1")).scalar()
            or 0
        )
        if not business_exists:
            bind.execute(
                sa.text(
                    "INSERT INTO business_settings (id, salon_name, currency) "
                    "VALUES (1, 'SalonPro', 'EGP')"
                )
            )
            business_exists = 1
        if shop_row and business_exists:
            assignments = {}
            for field in _COPY_FIELDS:
                if field in shop_cols and shop_row.get(field) is not None:
                    assignments[field] = shop_row[field]
            tax_rate_row = bind.execute(
                sa.text("SELECT tax_rate FROM business_settings WHERE id = 1")
            ).first()
            try:
                rate = float(tax_rate_row[0] or 0) if tax_rate_row else 0.0
            except (TypeError, ValueError):
                rate = 0.0
            assignments["tax_enabled"] = 1 if rate > 0 else 0
            if assignments:
                cols = ", ".join(f"{k} = :{k}" for k in assignments)
                bind.execute(
                    sa.text(f"UPDATE business_settings SET {cols} WHERE id = 1"),
                    assignments,
                )
        op.drop_table("shop_settings")


def downgrade():
    bind = _bind()
    if not _table_exists("shop_settings"):
        op.create_table(
            "shop_settings",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("shop_name", sa.String(), nullable=False, server_default="Salon Management Pro"),
            sa.Column("legal_name", sa.String(), nullable=True),
            sa.Column("phone", sa.String(), nullable=True),
            sa.Column("whatsapp", sa.String(), nullable=True),
            sa.Column("email", sa.String(), nullable=True),
            sa.Column("address", sa.String(), nullable=True),
            sa.Column("tax_number", sa.String(), nullable=True),
            sa.Column("commercial_register", sa.String(), nullable=True),
            sa.Column("logo_url", sa.String(), nullable=True),
            sa.Column("invoice_footer", sa.String(), nullable=True),
            sa.Column("currency_code", sa.String(), nullable=False, server_default="EGP"),
            sa.Column("currency_symbol", sa.String(), nullable=False, server_default="ج.م"),
            sa.Column("default_language", sa.String(), nullable=False, server_default="ar"),
            sa.Column("default_direction", sa.String(), nullable=False, server_default="rtl"),
            sa.Column("receipt_width", sa.String(), nullable=False, server_default="80mm"),
            sa.Column("tax_enabled", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("tax_rate", sa.Float(), nullable=False, server_default="0"),
            sa.Column("discount_enabled", sa.Integer(), nullable=False, server_default="1"),
            sa.Column("allow_negative_cash", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("max_upload_size_mb", sa.Integer(), nullable=False, server_default="20"),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=True),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
            sa.CheckConstraint("id = 1", name="ck_shop_settings_singleton"),
        )
    if _table_exists("business_settings"):
        biz_cols = _columns("business_settings")
        row = None
        if "id" in biz_cols:
            row = bind.execute(
                sa.text("SELECT * FROM business_settings WHERE id = 1")
            ).mappings().first()
        if row:
            def _get(field, default=None):
                return row.get(field, default) if field in biz_cols else default

            try:
                tax_rate = float(_get("tax_rate", 0) or 0)
            except (TypeError, ValueError):
                tax_rate = 0.0
            bind.execute(
                sa.text(
                    "INSERT INTO shop_settings (id, shop_name, legal_name, phone, whatsapp, "
                    "email, address, tax_number, commercial_register, logo_url, invoice_footer, "
                    "currency_code, currency_symbol, default_language, default_direction, "
                    "receipt_width, tax_enabled, tax_rate, discount_enabled, "
                    "allow_negative_cash, max_upload_size_mb) VALUES "
                    "(:id, :shop_name, :legal_name, :phone, :whatsapp, :email, :address, "
                    ":tax_number, :commercial_register, :logo_url, :invoice_footer, "
                    ":currency_code, :currency_symbol, :default_language, "
                    ":default_direction, :receipt_width, :tax_enabled, :tax_rate, "
                    ":discount_enabled, :allow_negative_cash, :max_upload_size_mb)"
                ),
                {
                    "id": 1,
                    "shop_name": _get("salon_name") or "Salon Management Pro",
                    "legal_name": _get("legal_name"),
                    "phone": _get("shop_phone"),
                    "whatsapp": _get("shop_whatsapp"),
                    "email": _get("business_email"),
                    "address": _get("address"),
                    "tax_number": _get("tax_id"),
                    "commercial_register": _get("commercial_register"),
                    "logo_url": _get("logo_url"),
                    "invoice_footer": _get("receipt_footer"),
                    "currency_code": _get("currency") or "EGP",
                    "currency_symbol": _get("currency_symbol", "ج.م"),
                    "default_language": _get("default_language", "ar"),
                    "default_direction": _get("default_direction", "rtl"),
                    "receipt_width": _get("receipt_width", "80mm"),
                    "tax_enabled": _get("tax_enabled", 1 if tax_rate > 0 else 0),
                    "tax_rate": tax_rate,
                    "discount_enabled": _get("discount_enabled", 1),
                    "allow_negative_cash": _get("allow_negative_cash", 0),
                    "max_upload_size_mb": _get("max_upload_size_mb", 20),
                },
            )
        present = [f for f in _LEGACY_COLUMNS if f in biz_cols]
        if present:
            with op.batch_alter_table("business_settings") as batch_op:
                for field in present:
                    batch_op.drop_column(field)

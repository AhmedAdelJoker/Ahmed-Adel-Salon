from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import require_owner, require_owner_manager_or_accountant
from app.crud.core_business import create_audit_log, get_shop_settings, update_shop_settings
from app.db.session import get_db
from app.models.user import User
from app.schemas.core_business import ShopSettingsBase, ShopSettingsOut

router = APIRouter(prefix="/shop-settings", tags=["shop-settings"])


def _legacy_view(row) -> dict:
    """Project the canonical business_settings row onto the legacy shape.

    Kept for back-compat: older clients still read/write /shop-settings with
    shop_name/phone/email/tax_number/invoice_footer/currency_code names,
    while the single source of truth is now the business_settings row.
    """
    return {
        "id": row.id,
        "shop_name": getattr(row, "salon_name", None),
        "legal_name": getattr(row, "legal_name", None),
        "phone": getattr(row, "shop_phone", None),
        "whatsapp": getattr(row, "shop_whatsapp", None),
        "email": getattr(row, "business_email", None),
        "address": getattr(row, "address", None),
        "tax_number": getattr(row, "tax_id", None),
        "commercial_register": getattr(row, "commercial_register", None),
        "logo_url": getattr(row, "logo_url", None),
        "invoice_footer": getattr(row, "receipt_footer", None),
        "currency_code": getattr(row, "currency", None),
        "currency_symbol": getattr(row, "currency_symbol", None),
        "default_language": getattr(row, "default_language", None),
        "default_direction": getattr(row, "default_direction", None),
        "receipt_width": getattr(row, "receipt_width", None),
        "tax_enabled": getattr(row, "tax_enabled", None),
        "tax_rate": float(getattr(row, "tax_rate", 0) or 0),
        "discount_enabled": getattr(row, "discount_enabled", None),
        "allow_negative_cash": getattr(row, "allow_negative_cash", None),
        "max_upload_size_mb": getattr(row, "max_upload_size_mb", None),
        "created_at": getattr(row, "created_at", None),
        "updated_at": getattr(row, "updated_at", None),
    }


@router.get("/", response_model=ShopSettingsOut)
def read_shop_settings(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    return _legacy_view(get_shop_settings(db))


@router.put("/", response_model=ShopSettingsOut)
def update_settings(
    payload: ShopSettingsBase,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner),
):
    old = get_shop_settings(db)
    values = payload.model_dump(exclude_unset=True)
    old_view = _legacy_view(old)
    old_values = {key: old_view.get(key) for key in values}
    updated = update_shop_settings(db, values)
    create_audit_log(
        db,
        action="SHOP_SETTINGS_UPDATED",
        entity_name="shop_settings",
        entity_id=str(updated.id),
        user_id=current_user.id,
        user_name=current_user.full_name or current_user.username,
        old_values=old_values,
        new_values=values,
    )
    return _legacy_view(updated)

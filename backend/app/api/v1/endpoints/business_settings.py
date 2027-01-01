import logging
import re
import uuid
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, Query, Response, UploadFile, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel
from sqlalchemy import update as sa_update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.api.deps import (
    require_owner,
    require_owner_manager_or_accountant,
    require_business_settings_writer,
    require_any_staff,
    ensure_page_access,
    ensure_working_hours_editor,
)
from app.core.config import settings
from app.core.errors import http_error
from app.core.rate_limit import rate_limit
from app.models.financial_rule_version import FinancialRuleVersion
from app.services.financial_policy import get_financial_policy, save_financial_policy
from app.models.user import User
from app.models.activity_log import ActivityLog
from app.models.business_settings import BusinessSettings
from app.models.public_site_content import LANDING_CONTENT_FIELDS, PublicSiteContent
from app.models.settings_revision import SettingsRevision
from app.schemas.business_settings import (
    BusinessSettingsRead,
    FinancialSettingsUpdate,
    LandingSettingsUpdate,
    LoyaltySettingsUpdate,
    ShopSettingsUpdate,
    WorkingHoursSettingsUpdate,
    normalize_print_settings,
)
from app.services.activity_log_service import log_activity
from app.services.settings_sections import (
    get_print_settings as _get_print_settings_merged,
    sync_loyalty_config,
    sync_print_config,
)
from app.utils.media import process_image_content, get_upload_path
from app.core.upload_security import validate_image, validate_video
from app.core.clock import utc_now_naive

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/business-settings", tags=["Business Settings"])


def _last_settings_editor(db: Session) -> dict[str, Any] | None:
    """Who most recently wrote settings, and when — for 409 conflict banners.

    BusinessSettings has no updated_by column; the activity log is the only
    durable record of the actor behind a version bump.
    """
    log = (
        db.query(ActivityLog)
        .filter(ActivityLog.action.in_(("UPDATE_BUSINESS_SETTINGS", "UPDATE_WORKING_HOURS")))
        .order_by(ActivityLog.created_at.desc())
        .first()
    )
    if not log:
        return None
    user = db.query(User).filter(User.id == log.user_id).first() if log.user_id else None
    name = (
        getattr(user, "full_name", None)
        or getattr(user, "username", None)
        if user
        else None
    )
    return {"name": name, "at": log.created_at.isoformat() if log.created_at else None}


# The fields `publish-site` copies into `public_site_snapshot`, and therefore
# the only fields the public site can ever see.
#
# Lifted to module scope because the staleness flag has to know this list to be
# honest. It used to compare `version` against `public_site_published_version`,
# which is correct only while every write that can change one of these fields
# also bumps `version`. A deployment where the two agree while the snapshot and
# the row disagree -- a field added to this list after a publish, a value
# written by anything other than the versioned PUT -- reports "published" and
# the owner's change never reaches the site. `landing_theme_id` is exactly that
# case in at least one database this branch has been run against: the row says
# `moss`, the snapshot says `gold`, and both version counters say 20.
PUBLIC_SNAPSHOT_FIELDS: tuple[str, ...] = (
    "salon_name", "shop_phone", "shop_whatsapp", "address", "logo_url",
    "public_slug", "working_hours",
    # Read by `booking_public` as `public_settings.get("currency")`, but never
    # snapshotted - so the public site always received `None` and fell back to
    # its own default no matter what the salon chose.
    "currency",
    "landing_hero_title", "landing_hero_subtitle", "landing_hero_badge",
    "landing_about_title", "landing_about_content",
    "landing_services_eyebrow", "landing_services_title", "landing_services_subtitle",
    "landing_portfolio_eyebrow", "landing_portfolio_title",
    "landing_booking_eyebrow", "landing_booking_title", "landing_booking_subtitle",
    "landing_location_eyebrow", "landing_location_title", "landing_location_description",
    # These three were on the model, in the pydantic schema, and rendered by the
    # public site - but missing from this list, so they never reached the
    # snapshot and the salon could not change a single word of them.
    "landing_location_open_label", "landing_location_closed_label",
    "landing_location_status_text",
    "landing_contact_eyebrow", "landing_contact_title", "landing_contact_subtitle",
    "landing_quick_actions_eyebrow", "landing_quick_actions_title", "landing_quick_actions_subtitle",
    "landing_final_title", "landing_final_subtitle", "landing_final_button_label",
    "landing_hero_highlight_title", "landing_hero_highlight_subtitle", "landing_hero_highlight_badge",
    "landing_public_header_badge",
    "landing_testimonials_eyebrow", "landing_testimonials_title", "landing_testimonials_subtitle",
    "landing_cover_image_url", "landing_theme_id",
    # Hero video + the motion master switch. Same trap as the fields above:
    # without these the owner could upload a clip, see it saved, and the public
    # site would never learn it existed.
    "landing_hero_video_url", "landing_video_poster_url",
    "landing_video_autoplay", "landing_video_muted", "landing_motion_enabled",
    "landing_show_staff", "landing_show_staff_bio",
    "landing_stats", "landing_features", "landing_trust_badges",
    "landing_testimonials", "landing_portfolio",
    "social_facebook", "social_instagram", "social_tiktok", "social_youtube",
)


_LANDING_FIELD_SET = frozenset(LANDING_CONTENT_FIELDS)


def _content_for_read(db: Session) -> PublicSiteContent:
    """The content singleton for read paths (never writes).

    A missing row yields an unsaved instance carrying column defaults, so
    read-only responses and staleness checks work on installs that have not
    written landing content yet without creating rows as a side effect.
    """
    content = db.query(PublicSiteContent).filter(PublicSiteContent.id == 1).first()
    return content if content is not None else PublicSiteContent(id=1)


def _get_or_create_public_site_content(
    db: Session, *, commit: bool = True
) -> PublicSiteContent:
    content = db.query(PublicSiteContent).filter(PublicSiteContent.id == 1).first()
    if content is not None:
        return content
    content = PublicSiteContent(id=1)
    db.add(content)
    if commit:
        db.commit()
    else:
        db.flush()
    db.refresh(content)
    return content


def _field_value(row, content, field: str):
    """Current stored value of a settings field, wherever it lives now."""
    source = content if field in _LANDING_FIELD_SET else row
    return getattr(source, field, None) if source is not None else None


def _snapshot_of(
    db: Session, row: BusinessSettings, content: PublicSiteContent | None = None
) -> dict:
    """The snapshot the rows would produce if published right now."""
    resolved_content = content if content is not None else _content_for_read(db)
    return {
        name: _field_value(row, resolved_content, name)
        for name in PUBLIC_SNAPSHOT_FIELDS
    }


def _public_site_is_stale(
    db: Session, row: BusinessSettings, content: PublicSiteContent | None = None
) -> bool:
    """Whether the live public site differs from what the owner has saved.

    Never-published is stale by definition. Beyond that, the version counters
    are only a fast path: if they match, the stored snapshot is still compared
    field by field, because that is the difference between "the owner pressed
    publish at the right moment" and "the public site actually shows what the
    settings row says".
    """
    published_version = getattr(row, "public_site_published_version", None)
    if published_version is None:
        return True
    stored = row.public_site_snapshot
    if not stored:
        return True
    if int(published_version) != int(getattr(row, "version", 1) or 1):
        return True
    return stored != _snapshot_of(db, row, content)


def _public_site_stale_fields(
    db: Session, row: BusinessSettings, content: PublicSiteContent | None = None
) -> list[str]:
    """Snapshot fields that differ from the live row right now.

    Empty when the stored snapshot already matches the row (i.e. the site is
    not stale). Used by the owner UI to explain *what* changed on the public
    site since the last publish instead of only flagging that it did.
    """
    stored = row.public_site_snapshot
    if not stored:
        return []
    current = _snapshot_of(db, row, content)
    changed = [
        to_camel(name)
        for name in PUBLIC_SNAPSHOT_FIELDS
        if stored.get(name) != current.get(name)
    ]
    return changed




# uploads/business now resolved lazily via get_upload_path("business") (SOT §5.2)

def _get_or_create_business_settings(db: Session) -> BusinessSettings:
    row = db.query(BusinessSettings).first()

    if row:
        # تأكد أن currency دائمًا لها قيمة
        if not getattr(row, "currency", None):
            row.currency = "EGP"
            db.add(row)
            db.commit()
            db.refresh(row)
        return row

    row = BusinessSettings(
        id=1,
        salon_name="SalonPro",
        shop_phone=None,
        shop_whatsapp=None,
        address=None,
        receipt_footer=None,
        currency="EGP",
    )
    db.add(row)
    try:
        db.commit()
    except IntegrityError:
        # A concurrent first request won the race between the SELECT above
        # and this INSERT (id=1 is the singleton key). Re-read the winner.
        db.rollback()
        row = db.query(BusinessSettings).first()
        if row is None:
            raise
        return row
    db.refresh(row)
    return row


def _row_to_response(db: Session, row: BusinessSettings, etag: bool = False):
    """Serialize the settings rows using camelCase aliases for the frontend.

    The API contract is still one flat payload: canonical columns come from
    `business_settings`, landing/social columns from `public_site_content`.
    """
    content = _content_for_read(db)
    data = {column.name: getattr(row, column.name, None) for column in BusinessSettings.__table__.columns}
    for field in LANDING_CONTENT_FIELDS:
        data[field] = getattr(content, field, None)
    schema = BusinessSettingsRead.model_validate(data)
    payload = schema.model_dump(by_alias=True, mode="json")
    # Without this the publish button stays disabled on a fresh install and
    # nothing can ever make the site public, because the flag is the only thing
    # that enables the button.
    payload["publicSiteStale"] = _public_site_is_stale(db, row, content)
    payload["staleFields"] = _public_site_stale_fields(db, row, content)
    # Old rows have NULL here; readers get the full documented baseline rather
    # than an empty object the frontend would have to guess at. The typed
    # print_config table wins when present; the JSON column is the fallback.
    payload["printSettings"] = _get_print_settings_merged(db, row.print_settings)
    out = JSONResponse(content=payload)
    if etag:
        # Returning a Response drops FastAPI's `response.headers` merge, so the
        # validator has to be stamped here instead.
        out.headers["ETag"] = f'W/"{getattr(row, "version", 1)}"'
    return out


_SETTINGS_FIELD_LABELS = {
    "working_hours": "ساعات العمل",
    "salon_name": "اسم المنشأة",
    "legal_name": "الاسم القانوني",
    "tax_id": "الرقم الضريبي",
    "business_email": "البريد الإلكتروني",
    "shop_phone": "رقم التواصل",
    "shop_whatsapp": "الواتساب",
    "address": "العنوان",
    "logo_url": "الشعار",
    "google_maps_url": "رابط الخريطة",
    "receipt_footer": "تذييل الإيصال",
    "currency": "العملة",
    "monthly_revenue_target": "هدف المبيعات الشهري",
    "loyalty_settings": "إعدادات الولاء",
    "print_settings": "إعدادات الطباعة",
    "hide_salaries_in_hr": "إخفاء الرواتب في جداول الموظفين",
}


def _changed_fields(before: dict, after: dict) -> list[str]:
    return [
        _SETTINGS_FIELD_LABELS.get(k, k)
        for k in after
        if before.get(k) != after.get(k)
    ]


def _jsonable(value):
    """JSON-safe snapshot of a column value for revision diffs."""
    from datetime import date, datetime
    from decimal import Decimal
    from enum import Enum

    if isinstance(value, Enum):
        return _jsonable(value.value)
    if isinstance(value, Decimal):
        return float(value)
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if isinstance(value, dict):
        return {str(k): _jsonable(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_jsonable(v) for v in value]
    if isinstance(value, (str, int, float, bool)) or value is None:
        return value
    return str(value)


def _record_revision(db: Session, row, new_version: int, actor_id, before: dict, after: dict, changed_raw: list[str]) -> None:
    """Append a restorable revision for the fields that actually changed."""
    if not changed_raw:
        return
    diff = {
        field: {"old": _jsonable(before.get(field)), "new": _jsonable(after.get(field))}
        for field in changed_raw
    }
    db.add(
        SettingsRevision(
            business_settings_id=row.id,
            version=new_version,
            actor_user_id=actor_id,
            diff=diff,
        )
    )


# Audit descriptions are human-readable Arabic strings of the form
#   "تعديل الإعدادات: اسم المنشأة, العملة (الإصدار 3)"
#   "نشر الموقع العام (الإصدار 2)"
# The version suffix and the comma-separated field list are the only structured
# parts; parsing them here keeps the UI from reaching into free text.
_AUDIT_VERSION_RE = re.compile(r"\(الإصدار\s*(\d+)\)\s*$")


def _parse_settings_audit_description(description: str | None) -> tuple[list[str], int | None]:
    text = description or ""
    version_match = _AUDIT_VERSION_RE.search(text)
    version = int(version_match.group(1)) if version_match else None
    head = text[: version_match.start()] if version_match else text
    fields: list[str] = []
    if ":" in head:
        fields = [part.strip() for part in head.split(":", 1)[1].split(",") if part.strip()]
    return fields, version


@router.get("")
def read_business_settings(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    ensure_page_access(current_user, "/owner/settings", "/owner/business-settings")
    row = _get_or_create_business_settings(db)
    return _row_to_response(db, row)


@router.get("/audit")
def settings_audit_trail(
    limit: int = Query(default=8, ge=1, le=50),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    """أحدث تغييرات الإعدادات: من أجراها، وماذا تغيّر، ومتى.

    The owner settings UI uses this for a compact change timeline. It deliberately
    reads the existing activity log instead of keeping a second history, so the
    timeline and the global audit page can never disagree about an event.
    """
    ensure_page_access(current_user, "/owner/settings", "/owner/business-settings")
    rows = (
        db.query(ActivityLog)
        .filter(ActivityLog.entity_type == "BusinessSettings")
        .order_by(ActivityLog.id.desc())
        .limit(limit)
        .all()
    )
    items = []
    for row in rows:
        fields, version = _parse_settings_audit_description(row.description)
        items.append(
            {
                "id": row.id,
                "action": row.action,
                "description": row.description or "",
                "created_at": row.created_at,
                "userName": (
                    (row.user.full_name or row.user.username) if row.user else None
                ),
                "fields": fields,
                "version": version,
            }
        )
    return {"items": items, "limit": limit}


_REVISION_SUMMARY_FIELDS = {"working_hours", "loyalty_settings", "print_settings", "financial_rules"}


@router.get("/revisions")
def list_settings_revisions(
    limit: int = Query(default=20, ge=1, le=50),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    """Restorable revision history (newest first), with summarized diffs."""
    ensure_page_access(current_user, "/owner/settings", "/owner/business-settings")
    rows = (
        db.query(SettingsRevision)
        .order_by(SettingsRevision.id.desc())
        .limit(limit)
        .all()
    )
    items = []
    for rev in rows:
        diff = rev.diff or {}
        actor = db.query(User).filter(User.id == rev.actor_user_id).first() if rev.actor_user_id else None
        summary = {}
        for field, change in diff.items():
            if field in _REVISION_SUMMARY_FIELDS:
                summary[field] = {"changed": True}
            elif isinstance(change, dict):
                summary[field] = {"old": change.get("old"), "new": change.get("new")}
        items.append(
            {
                "id": rev.id,
                "version": rev.version,
                "actorId": rev.actor_user_id,
                "actorName": (actor.full_name or actor.username) if actor else None,
                "created_at": rev.created_at.isoformat() if rev.created_at else None,
                "fields": [_SETTINGS_FIELD_LABELS.get(f, f) for f in diff.keys()],
                "diff": summary,
            }
        )
    return {"items": items, "limit": limit}


class RevisionRestorePayload(BaseModel):
    expected_version: int | None = Field(default=None, alias="expectedVersion")
    model_config = ConfigDict(populate_by_name=True)


@router.post("/revisions/{revision_id}/restore")
def restore_settings_revision(
    revision_id: int,
    payload: RevisionRestorePayload | None = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner),
):
    """Restore the field values captured by a revision (as a new revision)."""
    ensure_page_access(current_user, "/owner/settings", "/owner/business-settings")
    from decimal import Decimal

    rev = db.query(SettingsRevision).filter(SettingsRevision.id == revision_id).first()
    if rev is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="الإصدار غير موجود")

    row = _get_or_create_business_settings(db)
    current_version = int(getattr(row, "version", 1) or 1)
    expected = payload.expected_version if payload else None
    if expected is not None and int(expected) != current_version:
        return JSONResponse(
            status_code=status.HTTP_409_CONFLICT,
            content={
                "detail": "تغيّرت الإعدادات منذ فتحتها. راجع الاختلافات قبل الاستعادة.",
                "version": current_version,
            },
        )

    _SKIP_FIELDS = {"id", "version", "public_site_snapshot", "public_site_published_version", "public_site_published_at"}
    writable: dict[str, Any] = {}
    for field, change in (rev.diff or {}).items():
        if field in _SKIP_FIELDS or not (
            hasattr(row, field) or field in _LANDING_FIELD_SET
        ):
            continue
        value = change.get("old") if isinstance(change, dict) else None
        if field == "tax_rate" and value is not None:
            value = Decimal(str(value))
        writable[field] = value
    if not writable:
        raise HTTPException(status_code=400, detail="لا توجد قيم قابلة للاستعادة في هذا الإصدار")

    writable_content = {
        f: v for f, v in writable.items() if f in _LANDING_FIELD_SET
    }
    writable_canonical = {
        f: v for f, v in writable.items() if f not in _LANDING_FIELD_SET
    }

    content = (
        _get_or_create_public_site_content(db, commit=False)
        if any(f in _LANDING_FIELD_SET for f in writable)
        else None
    )
    before = {field: _field_value(row, content, field) for field in writable}
    changed_raw = [f for f in writable if before.get(f) != writable.get(f)]
    if not changed_raw:
        return _row_to_response(db, row, etag=True)

    new_version = current_version + 1
    result = db.execute(
        sa_update(BusinessSettings)
        .where(BusinessSettings.id == row.id, BusinessSettings.version == current_version)
        .values(**writable_canonical, version=new_version)
        .execution_options(synchronize_session=False)
    )
    if result.rowcount != 1:
        db.rollback()
        fresh = _get_or_create_business_settings(db)
        return JSONResponse(
            status_code=status.HTTP_409_CONFLICT,
            content={
                "detail": "تم تعديل الإعدادات من مستخدم آخر أثناء الاستعادة.",
                "version": int(getattr(fresh, "version", 1) or 1),
            },
        )

    if writable_content:
        if content is None:
            content = _get_or_create_public_site_content(db, commit=False)
        for field_name, value in writable_content.items():
            setattr(content, field_name, value)
        db.add(content)

    # Restored loyalty/print documents must land in the normalized tables
    # too, in this same transaction (see _apply_business_settings_update).
    if "loyalty_settings" in writable_canonical:
        sync_loyalty_config(db, writable_canonical["loyalty_settings"])
    if "print_settings" in writable_canonical:
        sync_print_config(db, writable_canonical["print_settings"])

    # Restoring a tax_rate replay must not diverge from the policy
    # document: sync it (plus a FinancialRuleVersion) in this transaction,
    # exactly like the direct shop-settings write above.
    if "tax_rate" in writable_canonical:
        from decimal import Decimal as _Decimal

        _restored_tax = _Decimal(str(writable_canonical["tax_rate"] or 0))
        _policy_before = get_financial_policy(db)
        if _restored_tax != _Decimal(str(_policy_before.get("taxRate") or 0)):
            _saved_policy = save_financial_policy(
                db, {**_policy_before, "taxRate": float(_restored_tax)}
            )
            _fin_version = (getattr(row, "financial_rules_version", None) or 1) + 1
            row.financial_rules_version = _fin_version
            db.add(row)
            db.add(
                FinancialRuleVersion(
                    version=_fin_version,
                    changed_by_id=current_user.id,
                    reason=None,
                    old_values=_policy_before,
                    new_values={
                        k: v for k, v in _saved_policy.items() if k != "version"
                    },
                )
            )
            db.flush()

    _record_revision(db, row, new_version, current_user.id, before, writable, changed_raw)
    labels = [_SETTINGS_FIELD_LABELS.get(f, f) for f in changed_raw]
    log_activity(
        db,
        user_id=current_user.id,
        action="UPDATE_BUSINESS_SETTINGS",
        entity_type="BusinessSettings",
        entity_id=str(row.id),
        description=f"استعادة إصدار {rev.version}: {', '.join(labels)} (الإصدار {new_version})",
        commit=False,
    )
    db.commit()
    db.refresh(row)
    if "tax_rate" in writable_canonical:
        try:
            row.tax_enabled = 1 if float(writable_canonical["tax_rate"] or 0) > 0 else 0
        except (TypeError, ValueError):
            row.tax_enabled = 0
        db.add(row)
        db.commit()
        db.refresh(row)
    return _row_to_response(db, row, etag=True)


@router.get("/loyalty/preview")
def loyalty_impact_preview(
    points_per_egp: float | None = Query(default=None, ge=0.01, le=1.0),
    redemption_rate: float | None = Query(default=None, ge=0.1, le=2.0),
    points_expiry_months: int | None = Query(default=None, ge=0, le=60),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_business_settings_writer),
):
    """Impact of proposed loyalty rates on existing point balances.

    Read-only what-if: how many customers hold points, their total value at
    the current vs proposed redemption rate, and how many balances would
    expire under the proposed expiry window. Lets the owner confirm with
    eyes open instead of discovering the delta from customers.
    """
    ensure_page_access(current_user, "/owner/settings", "/owner/business-settings")
    from decimal import Decimal

    from app.models.customer import Customer
    from app.services.loyalty_service import _points_cutoff, get_loyalty_settings

    current = get_loyalty_settings(db) or {}
    old_redemption = Decimal(str(current.get("redemption_rate", 0.5)))
    new_redemption = (
        Decimal(str(redemption_rate)) if redemption_rate is not None else old_redemption
    )
    new_expiry = (
        int(points_expiry_months)
        if points_expiry_months is not None
        else int(current.get("points_expiry_months", 0) or 0)
    )

    holders = (
        db.query(Customer)
        .filter(Customer.loyalty_points > 0)
        .all()
    )
    # Archived customers are excluded when the column exists (it does).
    holders = [c for c in holders if not getattr(c, "is_deleted", False)]
    total_points = sum(
        (Decimal(str(c.loyalty_points or 0)) for c in holders), Decimal("0")
    )

    expiring = 0
    if new_expiry > 0:
        cutoff = _points_cutoff(new_expiry)

        def _strip(value):
            return value.replace(tzinfo=None) if getattr(value, "tzinfo", None) else value

        for c in holders:
            earned = getattr(c, "loyalty_points_earned_at", None)
            if earned is not None and _strip(earned) < _strip(cutoff):
                expiring += 1

    current_value = (total_points * old_redemption).quantize(Decimal("0.01"))
    new_value = (total_points * new_redemption).quantize(Decimal("0.01"))
    return {
        "customersWithPoints": len(holders),
        "totalPoints": str(total_points.quantize(Decimal("0.01"))),
        "currentPointsPerEgp": current.get("points_per_egp"),
        "newPointsPerEgp": points_per_egp if points_per_egp is not None else current.get("points_per_egp"),
        "currentRedemptionRate": str(old_redemption),
        "newRedemptionRate": str(new_redemption),
        "currentValueEgp": str(current_value),
        "newValueEgp": str(new_value),
        "valueDeltaEgp": str((new_value - current_value).quantize(Decimal("0.01"))),
        "currentExpiryMonths": int(current.get("points_expiry_months", 0) or 0),
        "newExpiryMonths": new_expiry,
        "pointsExpiringCustomers": expiring,
    }


def _apply_business_settings_update(
    db: Session,
    current_user: User,
    incoming: dict[str, Any],
    *,
    expected_version: int | None,
    merge: bool | None,
    base_values: dict[str, Any] | None,
):
    """Shared write path for every PATCH settings domain.

    Owns page-access and role gates, optimistic locking (plain 409 and the
    safe-merge mode), revision recording and the activity audit — all in
    the same transaction as the field writes.
    """
    ensure_page_access(current_user, "/owner/settings", "/owner/business-settings")
    if "working_hours" in incoming:
        ensure_working_hours_editor(current_user)

    # Managers operate the schedule; everything else (identity, tax, loyalty,
    # landing content, financial references) is owner/admin territory. The
    # frontend shows managers only the hours tab, so mirror that here instead
    # of trusting the shorter UI to police a wider API.
    _role = str(getattr(current_user, "role", "") or "").strip().lower()
    if _role not in ("owner", "admin"):
        # Managers operate the schedule; every other domain (identity, tax,
        # loyalty, landing, financial) is owner/admin territory.
        if set(incoming) - {"working_hours"}:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="تعديل إعدادات المنشأة متاح للمالك فقط؛ المدير يعدّل ساعات العمل",
            )

    row = _get_or_create_business_settings(db)

    # Landing fields live on the content singleton; fetch it once so every
    # conflict comparison below reads pre-write values from the right row.
    content = (
        _get_or_create_public_site_content(db, commit=False)
        if any(field in _LANDING_FIELD_SET for field in incoming)
        else None
    )

    if not incoming:
        return _row_to_response(db, row)
    expected = expected_version
    current_version = int(getattr(row, "version", 1) or 1)

    merge_mode = bool(merge)
    conflicts: list[dict[str, Any]] = []

    if expected is not None and int(expected) != current_version and not merge_mode:
        changed = [
            {
                "field": field_name,
                "base": None,
                "server": _field_value(row, content, field_name),
                "incoming": value,
            }
            for field_name, value in incoming.items()
            if _field_value(row, content, field_name) != value
        ]
        return JSONResponse(
            status_code=status.HTTP_409_CONFLICT,
            content={
                "detail": (
                    "تم تعديل الإعدادات من مستخدم آخر بعد أن فتحتها. "
                    "راجع الاختلافات قبل المتابعة."
                ),
                "conflicts": changed,
                "version": current_version,
                "last_editor": _last_settings_editor(db),
            },
        )

    before = {field: _field_value(row, content, field) for field in incoming}

    if merge_mode:
        # A merge is only safe when we know the common ancestor version. If no
        # explicit per-field baseline is provided, derive conflicts against the
        # currently stored row rather than guessing.
        base_values = base_values or {}
        safe_incoming: dict[str, Any] = {}
        for field_name, value in incoming.items():
            current_value = before.get(field_name)
            base_value = base_values.get(field_name, current_value)
            server_changed = current_value != base_value
            incoming_changed = value != base_value
            if server_changed and incoming_changed and value != current_value:
                conflicts.append({
                    "field": field_name,
                    "base": base_value,
                    "server": current_value,
                    "incoming": value,
                })
            elif incoming_changed:
                safe_incoming[field_name] = value

        if conflicts:
            return JSONResponse(
                status_code=status.HTTP_409_CONFLICT,
                content={
                    "detail": "تعارض في بعض الحقول؛ الحقول المتعارضة لم تتغيّر.",
                    "conflicts": conflicts,
                    "version": current_version,
                    "last_editor": _last_settings_editor(db),
                },
            )
        incoming = safe_incoming
        if not incoming:
            return _row_to_response(db, row, etag=True)

    writable = {
        field_name: value
        for field_name, value in incoming.items()
        if hasattr(row, field_name) or field_name in _LANDING_FIELD_SET
    }
    writable_content = {
        field_name: value
        for field_name, value in writable.items()
        if field_name in _LANDING_FIELD_SET
    }
    writable_canonical = {
        field_name: value
        for field_name, value in writable.items()
        if field_name not in _LANDING_FIELD_SET
    }
    changed = _changed_fields(before, writable)
    new_version = current_version + 1

    # --- Financial-rules tax sync -------------------------------------------------
    # tax_rate is mirrored from financial_rules.taxRate (the rules PUT owns
    # both writes). Letting this door move the effective VAT alone left the
    # two sources disagreeing — no FinancialRuleVersion, no maker–checker.
    # Sync the policy document + version row in THIS transaction (committed
    # with the settings write below); when the second-approver gate is on,
    # refuse the shortcut entirely so tax changes only happen from the
    # Financial Rules page with a co-signer.
    _tax_policy_sync: tuple[dict, Any] | None = None
    if "tax_rate" in writable_canonical:
        from decimal import Decimal

        _incoming_tax = Decimal(str(writable_canonical["tax_rate"] or 0))
        _policy_before = get_financial_policy(db)
        if _incoming_tax != Decimal(str(_policy_before.get("taxRate") or 0)):
            if _policy_before.get("requireSecondApproverForSensitiveRules"):
                raise http_error(
                    403,
                    "SECOND_APPROVER_REQUIRED",
                    "تغيير نسبة الضريبة من إعدادات المنشأة متاح فقط عبر صفحة القواعد المالية مع اعتماد ثانٍ",
                )
            _tax_policy_sync = (_policy_before, _incoming_tax)

    # Atomic optimistic lock: the version bump and the field writes land in a
    # single conditional UPDATE, so two concurrent writers cannot both pass
    # the read-check above and silently clobber each other (lost update). A
    # zero rowcount means another transaction won the race after our read.
    result = db.execute(
        sa_update(BusinessSettings)
        .where(
            BusinessSettings.id == row.id,
            BusinessSettings.version == current_version,
        )
        .values(**writable_canonical, version=new_version)
        .execution_options(synchronize_session=False)
    )
    if result.rowcount != 1:
        db.rollback()
        fresh = _get_or_create_business_settings(db)
        fresh_content = _content_for_read(db)
        fresh_version = int(getattr(fresh, "version", 1) or 1)
        fresh_changed = [
            {
                "field": field_name,
                "base": before.get(field_name),
                "server": _field_value(fresh, fresh_content, field_name),
                "incoming": value,
            }
            for field_name, value in writable.items()
            if _field_value(fresh, fresh_content, field_name) != value
        ]
        return JSONResponse(
            status_code=status.HTTP_409_CONFLICT,
            content={
                "detail": (
                    "تم تعديل الإعدادات من مستخدم آخر بعد أن فتحتها. "
                    "راجع الاختلافات قبل المتابعة."
                ),
                "conflicts": fresh_changed,
                "version": fresh_version,
                "last_editor": _last_settings_editor(db),
            },
        )

    if writable_content:
        if content is None:
            content = _get_or_create_public_site_content(db, commit=False)
        for field_name, value in writable_content.items():
            setattr(content, field_name, value)
        db.add(content)

    # Keep the normalized loyalty/print tables in the same transaction as
    # the JSON mirror above, so the two representations can never diverge.
    if "loyalty_settings" in writable_canonical:
        sync_loyalty_config(db, writable_canonical["loyalty_settings"])
    if "print_settings" in writable_canonical:
        sync_print_config(db, writable_canonical["print_settings"])

    if _tax_policy_sync is not None:
        _policy_before, _incoming_tax = _tax_policy_sync
        _saved_policy = save_financial_policy(
            db, {**_policy_before, "taxRate": float(_incoming_tax)}
        )
        _fin_version = (getattr(row, "financial_rules_version", None) or 1) + 1
        row.financial_rules_version = _fin_version
        db.add(row)
        db.add(
            FinancialRuleVersion(
                version=_fin_version,
                changed_by_id=current_user.id,
                reason=None,
                old_values=_policy_before,
                new_values={
                    k: v for k, v in _saved_policy.items() if k != "version"
                },
            )
        )
        db.flush()

    if changed:
        _record_revision(
            db, row, new_version, current_user.id, before, writable,
            [f for f in writable if before.get(f) != writable.get(f)],
        )
        labels = {
            "UPDATE_BUSINESS_SETTINGS": "تعديل الإعدادات",
            "UPDATE_WORKING_HOURS": "تعديل ساعات العمل",
        }
        # Same transaction as the settings write: either both land or neither.
        log_activity(
            db,
            user_id=current_user.id,
            action=(
                "UPDATE_WORKING_HOURS"
                if "working_hours" in writable
                else "UPDATE_BUSINESS_SETTINGS"
            ),
            entity_type="BusinessSettings",
            entity_id=str(row.id),
            description=(
                f"{labels['UPDATE_WORKING_HOURS'] if 'working_hours' in writable else labels['UPDATE_BUSINESS_SETTINGS']}"
                f": {', '.join(changed)} (الإصدار {new_version})"
            ),
            commit=False,
        )

    db.commit()
    db.refresh(row)
    if "tax_rate" in writable_canonical:
        try:
            row.tax_enabled = 1 if float(writable_canonical["tax_rate"] or 0) > 0 else 0
        except (TypeError, ValueError):
            row.tax_enabled = 0
        db.add(row)
        db.commit()
        db.refresh(row)

    return _row_to_response(db, row, etag=True)


_SETTINGS_WRITE_LIMIT = [
    Depends(
        rate_limit(
            "business_settings_write",
            max_requests=settings.SETTINGS_WRITE_RATE_LIMIT_MAX_REQUESTS,
            window_seconds=settings.RATE_LIMIT_WINDOW_SECONDS,
        )
    )
]

_SETTINGS_CONTROL_FIELDS = {"expected_version", "merge", "base_values"}


def _run_domain_update(db: Session, current_user: User, payload) -> Response:
    return _apply_business_settings_update(
        db,
        current_user,
        payload.model_dump(exclude_none=True, exclude=_SETTINGS_CONTROL_FIELDS),
        expected_version=payload.expected_version,
        merge=payload.merge,
        base_values=payload.base_values,
    )


@router.patch("/shop", dependencies=_SETTINGS_WRITE_LIMIT)
def update_shop_settings(
    payload: ShopSettingsUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_business_settings_writer),
):
    """Shop identity, structured address, tax/VAT, receipt footer, print prefs
    and the F-10 salary-hiding privacy toggle (owner/admin only)."""
    return _run_domain_update(db, current_user, payload)


@router.patch("/working-hours", dependencies=_SETTINGS_WRITE_LIMIT)
def update_working_hours_settings(
    payload: WorkingHoursSettingsUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_business_settings_writer),
):
    """Working schedule only — the one domain managers may also write."""
    return _run_domain_update(db, current_user, payload)


@router.patch("/landing", dependencies=_SETTINGS_WRITE_LIMIT)
def update_landing_settings(
    payload: LandingSettingsUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_business_settings_writer),
):
    """Public-site copy, media flags and social links."""
    return _run_domain_update(db, current_user, payload)


@router.patch("/loyalty", dependencies=_SETTINGS_WRITE_LIMIT)
def update_loyalty_settings(
    payload: LoyaltySettingsUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_business_settings_writer),
):
    """Loyalty points economy configuration."""
    return _run_domain_update(db, current_user, payload)


@router.patch("/financial", dependencies=_SETTINGS_WRITE_LIMIT)
def update_financial_settings(
    payload: FinancialSettingsUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_business_settings_writer),
):
    """Owner financial references (monthly revenue target)."""
    return _run_domain_update(db, current_user, payload)


@router.post("/logo", response_model=BusinessSettingsRead)
async def upload_business_logo(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner),
):
    """رفع لوجو المحل وتحديث الإعدادات."""
    ensure_page_access(current_user, "/owner/settings", "/owner/business-settings")
    row = _get_or_create_business_settings(db)
    # Phase 3: validate MIME/size/filename before processing
    content = await validate_image(file, max_size=5 * 1024 * 1024)
    upload_dir = get_upload_path("business")
    filename = process_image_content(content, file.filename, upload_dir)
    _old_logo = row.logo_url
    row.logo_url = f"/uploads/business/{filename}"
    # The logo is a published-snapshot field: bump the version (and audit in
    # the same transaction) so conflict detection and staleness stay honest
    # instead of this write being invisible to every other editor.
    row.version = int(getattr(row, "version", 1) or 1) + 1
    _record_revision(
        db, row, row.version, current_user.id,
        {"logo_url": _old_logo}, {"logo_url": row.logo_url}, ["logo_url"],
    )
    log_activity(
        db,
        user_id=current_user.id,
        action="UPDATE_BUSINESS_SETTINGS",
        entity_type="BusinessSettings",
        entity_id=str(row.id),
        description=f"تعديل الإعدادات: logo_url (الإصدار {row.version})",
        commit=False,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return _row_to_response(db, row)


@router.post("/media")
async def upload_business_media(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner),
):
    """رفع صورة للصفحة العامة (غلاف أو معرض)."""
    ensure_page_access(current_user, "/owner/settings", "/owner/business-settings")
    # Phase 3: validate MIME/size/filename before processing
    content = await validate_image(file, max_size=10 * 1024 * 1024)
    upload_dir = get_upload_path("business")
    filename = process_image_content(content, file.filename, upload_dir)
    # رابط نسبي — الفرونت-إند يضيف STATIC_URL أمامه
    url = f"/uploads/business/{filename}"
    return {"url": url}


# A hero clip is decor, not an asset library: it is one file per salon, it is
# looped behind the headline, and it is competing with the LCP image for the
# visitor's bandwidth. 25 MB is comfortably above a 10-15s phone recording at
# 1080p and below the point where a visitor on mobile data abandons the page.
MAX_HERO_VIDEO_BYTES = 25 * 1024 * 1024


@router.post("/hero-video")
async def upload_hero_video(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner),
):
    """رفع فيديو قصير لخلفية الـ Hero.

    Unlike `/media`, the bytes are stored verbatim: there is no image pipeline to
    run, and re-encoding a clip server-side would strip the poster frame and cost
    more than the upload itself. Validation is extension + size (see
    `validate_video`), which is what the rest of the upload surface does.
    """
    ensure_page_access(current_user, "/owner/settings", "/owner/business-settings")
    content = await validate_video(file, max_size=MAX_HERO_VIDEO_BYTES)

    upload_dir = get_upload_path("business")
    upload_dir.mkdir(parents=True, exist_ok=True)

    # The sanitizer inside validate_upload already reduced the name; keep the
    # suffix it validated against so the stored extension matches what the
    # public site will be asked to play.
    suffix = Path(file.filename or "").suffix.lower() or ".mp4"
    if suffix not in {".mp4", ".webm"}:
        suffix = ".mp4"
    filename = f"hero_{uuid.uuid4().hex}{suffix}"

    (upload_dir / filename).write_bytes(content)
    return {"url": f"/uploads/business/{filename}", "size": len(content)}


@router.post("/publish-site")
def publish_site(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner),
):
    """نشر تعديلات الموقع العام للجمهور."""
    ensure_page_access(current_user, "/owner/settings", "/owner/business-settings", "/owner/settings?tab=website")
    from datetime import datetime

    row = _get_or_create_business_settings(db)
    row.public_site_published_at = utc_now_naive()

    # Snapshot: نسخ الإعدادات العامة الحالية لاستخدامها في الصفحة العامة
    row.public_site_snapshot = _snapshot_of(db, row)
    row.public_site_published_version = int(getattr(row, "version", 1) or 1)

    # Same transaction as the snapshot write: a "published" audit row must
    # never survive a failed commit of the publish itself.
    log_activity(
        db,
        user_id=current_user.id,
        action="PUBLISH_PUBLIC_SITE",
        entity_type="BusinessSettings",
        entity_id=str(row.id),
        description=f"نشر الموقع العام (الإصدار {row.public_site_published_version})",
        commit=False,
    )

    db.add(row)
    db.commit()
    db.refresh(row)
    return _row_to_response(db, row)
import re
import uuid
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, File, HTTPException, Query, Response, UploadFile, status
from fastapi.responses import JSONResponse
from pydantic.alias_generators import to_camel
from sqlalchemy import update as sa_update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.api.deps import (
    require_owner,
    require_owner_or_manager,
    require_business_settings_writer,
    require_any_staff,
    ensure_working_hours_editor,
)
from app.core.config import settings
from app.core.rate_limit import rate_limit
from app.models.user import User
from app.models.activity_log import ActivityLog
from app.models.business_settings import BusinessSettings
from app.schemas.business_settings import (
    BusinessSettingsRead,
    BusinessSettingsUpdate,
    normalize_print_settings,
)
from app.services.activity_log_service import log_activity
from app.utils.media import process_image_content, get_upload_path
from app.core.upload_security import validate_image, validate_video
from app.core.clock import utc_now_naive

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


def _snapshot_of(row: BusinessSettings) -> dict:
    """The snapshot the row would produce if it were published right now."""
    return {name: getattr(row, name, None) for name in PUBLIC_SNAPSHOT_FIELDS}


def _public_site_is_stale(row: BusinessSettings) -> bool:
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
    return stored != _snapshot_of(row)


def _public_site_stale_fields(row: BusinessSettings) -> list[str]:
    """Snapshot fields that differ from the live row right now.

    Empty when the stored snapshot already matches the row (i.e. the site is
    not stale). Used by the owner UI to explain *what* changed on the public
    site since the last publish instead of only flagging that it did.
    """
    stored = row.public_site_snapshot
    if not stored:
        return []
    current = _snapshot_of(row)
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


def _row_to_response(row: BusinessSettings, etag: bool = False):
    """Serialize the ORM row using camelCase aliases for the React frontend."""
    schema = BusinessSettingsRead.model_validate(row)
    payload = schema.model_dump(by_alias=True, mode="json")
    # Without this the publish button stays disabled on a fresh install and
    # nothing can ever make the site public, because the flag is the only thing
    # that enables the button.
    payload["publicSiteStale"] = _public_site_is_stale(row)
    payload["staleFields"] = _public_site_stale_fields(row)
    # Old rows have NULL here; readers get the full documented baseline rather
    # than an empty object the frontend would have to guess at.
    payload["printSettings"] = normalize_print_settings(row.print_settings)
    out = JSONResponse(content=payload)
    if etag:
        # Returning a Response drops FastAPI's `response.headers` merge, so the
        # validator has to be stamped here instead.
        out.headers["ETag"] = f'W/"{getattr(row, "version", 1)}"'
    return out


def _changed_fields(before: dict, after: dict) -> list[str]:
    labels = {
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
    }
    return [labels.get(k, k) for k in after if before.get(k) != after.get(k)]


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
    row = _get_or_create_business_settings(db)
    return _row_to_response(row)


@router.get("/audit")
def settings_audit_trail(
    limit: int = Query(default=8, ge=1, le=50),
    db: Session = Depends(get_db),
    _: User = Depends(require_owner_or_manager),
):
    """أحدث تغييرات الإعدادات: من أجراها، وماذا تغيّر، ومتى.

    The owner settings UI uses this for a compact change timeline. It deliberately
    reads the existing activity log instead of keeping a second history, so the
    timeline and the global audit page can never disagree about an event.
    """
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


@router.put(
    "",
    dependencies=[
        Depends(
            rate_limit(
                "business_settings_write",
                max_requests=settings.SETTINGS_WRITE_RATE_LIMIT_MAX_REQUESTS,
                window_seconds=settings.RATE_LIMIT_WINDOW_SECONDS,
            )
        )
    ],
)
def update_business_settings(
    payload: BusinessSettingsUpdate,
    response: Response,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_business_settings_writer),
):
    if "working_hours" in payload.model_fields_set:
        ensure_working_hours_editor(current_user)

    # Managers operate the schedule; everything else (identity, tax, loyalty,
    # landing content, financial references) is owner/admin territory. The
    # frontend shows managers only the hours tab, so mirror that here instead
    # of trusting the shorter UI to police a wider API.
    _role = str(getattr(current_user, "role", "") or "").strip().lower()
    if _role not in ("owner", "admin"):
        _control_fields = {"expected_version", "merge", "base_values"}
        _data_fields = set(payload.model_fields_set) - _control_fields
        if _data_fields - {"working_hours"}:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="تعديل إعدادات المنشأة متاح للمالك فقط؛ المدير يعدّل ساعات العمل",
            )

    row = _get_or_create_business_settings(db)

    incoming = payload.model_dump(exclude_none=True, exclude={"expected_version", "merge", "base_values"})
    if not incoming:
        return _row_to_response(row)
    expected = payload.expected_version
    current_version = int(getattr(row, "version", 1) or 1)

    merge_mode = bool(payload.merge)
    conflicts: list[dict[str, Any]] = []

    if expected is not None and int(expected) != current_version and not merge_mode:
        changed = [
            {
                "field": field_name,
                "base": None,
                "server": getattr(row, field_name, None),
                "incoming": value,
            }
            for field_name, value in incoming.items()
            if getattr(row, field_name, None) != value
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

    before = {field: getattr(row, field, None) for field in incoming}

    if merge_mode:
        # A merge is only safe when we know the common ancestor version. If no
        # explicit per-field baseline is provided, derive conflicts against the
        # currently stored row rather than guessing.
        base_values = payload.base_values or {}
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
            return _row_to_response(row, etag=True)

    writable = {
        field_name: value
        for field_name, value in incoming.items()
        if hasattr(row, field_name)
    }
    changed = _changed_fields(before, writable)
    new_version = current_version + 1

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
        .values(**writable, version=new_version)
        .execution_options(synchronize_session=False)
    )
    if result.rowcount != 1:
        db.rollback()
        fresh = _get_or_create_business_settings(db)
        fresh_version = int(getattr(fresh, "version", 1) or 1)
        fresh_changed = [
            {
                "field": field_name,
                "base": before.get(field_name),
                "server": getattr(fresh, field_name, None),
                "incoming": value,
            }
            for field_name, value in writable.items()
            if getattr(fresh, field_name, None) != value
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

    if changed:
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

    return _row_to_response(row, etag=True)


@router.post("/logo", response_model=BusinessSettingsRead)
async def upload_business_logo(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner),
):
    """رفع لوجو المحل وتحديث الإعدادات."""
    row = _get_or_create_business_settings(db)
    # Phase 3: validate MIME/size/filename before processing
    content = await validate_image(file, max_size=5 * 1024 * 1024)
    upload_dir = get_upload_path("business")
    filename = process_image_content(content, file.filename, upload_dir)
    row.logo_url = f"/uploads/business/{filename}"
    # The logo is a published-snapshot field: bump the version (and audit in
    # the same transaction) so conflict detection and staleness stay honest
    # instead of this write being invisible to every other editor.
    row.version = int(getattr(row, "version", 1) or 1) + 1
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
    return _row_to_response(row)


@router.post("/media")
async def upload_business_media(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner),
):
    """رفع صورة للصفحة العامة (غلاف أو معرض)."""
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
    from datetime import datetime

    row = _get_or_create_business_settings(db)
    row.public_site_published_at = utc_now_naive()

    # Snapshot: نسخ الإعدادات العامة الحالية لاستخدامها في الصفحة العامة
    row.public_site_snapshot = _snapshot_of(row)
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
    return _row_to_response(row)

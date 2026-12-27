"""Saved appointment templates (service bundles) on the business settings row.

Stored as JSON for the first version; the API boundary validates every item so
a hand-edited row can never crash the booking dialog (malformed legacy rows are
skipped on read).

Concurrent PUTs used to be last-writer-wins: two receptionists editing the
bundle list at the same time silently dropped one edit. The list now carries a
content-derived `version` (a hash of the validated items), so a stale writer is
answered 409 without adding a column or a migration.
"""
import hashlib
import json

from sqlalchemy.orm import Session

from app.core.errors import http_error
from app.models.business_settings import BusinessSettings
from app.models.user import User
from app.schemas.appointment import AppointmentTemplate, AppointmentTemplateList

MAX_TEMPLATES = 50


def templates_version(items: list[AppointmentTemplate]) -> str:
    """Stable optimistic-locking token for the current bundle list."""
    canonical = json.dumps(
        [item.model_dump() for item in items],
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
        default=str,
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:16]


def _read_templates(settings: BusinessSettings | None) -> AppointmentTemplateList:
    raw = (settings.appointment_templates if settings else None) or []
    items: list[AppointmentTemplate] = []
    for row in raw:
        try:
            items.append(AppointmentTemplate.model_validate(row))
        except Exception:  # noqa: BLE001 - one bad row must not hide the rest
            continue
    return AppointmentTemplateList(items=items, version=templates_version(items))


def list_templates(db: Session) -> AppointmentTemplateList:
    return _read_templates(db.query(BusinessSettings).first())


def replace_templates(
    db: Session, payload: AppointmentTemplateList, user: User
) -> AppointmentTemplateList:
    if len(payload.items) > MAX_TEMPLATES:
        raise http_error(
            422,
            "TOO_MANY_TEMPLATES",
            f"الحد الأقصى {MAX_TEMPLATES} قالبًا.",
        )
    ids = [item.id for item in payload.items]
    if len(ids) != len(set(ids)):
        raise http_error(
            422,
            "DUPLICATE_TEMPLATE_ID",
            "معرّفات القوالب يجب أن تكون فريدة.",
        )

    # Lock the settings row before comparing the version: on PostgreSQL two
    # concurrent stale writers would otherwise both read the old hash and both
    # pass the check. SQLite ignores FOR UPDATE, where the last write still
    # wins at the DB level but the check narrows the window.
    settings = db.query(BusinessSettings).with_for_update().first()
    if payload.version is not None:
        current = _read_templates(settings)
        if payload.version != current.version:
            raise http_error(
                409,
                "TEMPLATE_VERSION_CONFLICT",
                "تم تعديل القوالب من مكان آخر — حدّث الصفحة ثم أعد المحاولة",
                current_version=current.version,
            )

    if settings is None:
        settings = BusinessSettings(salon_name="Salon Pro")
        db.add(settings)
        db.flush()
    settings.appointment_templates = [item.model_dump() for item in payload.items]
    db.commit()
    db.refresh(settings)
    return _read_templates(settings)

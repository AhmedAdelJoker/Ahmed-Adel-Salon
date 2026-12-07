"""Owner cockpit endpoint: validation + cache around `owner_dashboard`.

All aggregation logic lives in `app.services.owner_dashboard` so it can be
tested without HTTP. This router owns only what is HTTP-shaped: period /
employee validation, the short-TTL report cache (keyed on the settings
version because the payload embeds the monthly target), and the ETag.
"""

import logging

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from sqlalchemy.orm import Session

from app.core.clock import salon_now
from app.db.session import get_db
from app.api.deps import require_owner_or_manager
from app.models.business_settings import BusinessSettings
from app.models.employee import Employee
from app.models.user import User
from app.schemas.dashboard import OwnerDashboardStatsRead
from app.services import report_cache
from app.services.owner_dashboard import build_dashboard_stats

router = APIRouter(prefix="/owner", tags=["Owner Reports"])

logger = logging.getLogger(__name__)

ALLOWED_PERIODS = ("today", "yesterday", "week", "month", "year")


@router.get("/dashboard-stats", response_model=OwnerDashboardStatsRead)
def get_dashboard_stats(
    request: Request,
    response: Response,
    scope: str | None = Query(None),
    period: str | None = Query(None),
    employee_id: int | None = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_or_manager),
):
    # Compat: the frontend sends ?period=week, legacy clients ?scope=today.
    raw_scope = scope or period
    effective_scope = (raw_scope or "today").lower()
    if effective_scope not in ALLOWED_PERIODS:
        # A period this endpoint does not know is a client bug, not a
        # "today" request. Silently answering a different window than the
        # one asked for is how a year view ends up showing today's numbers
        # under a year label.
        raise HTTPException(
            status_code=422,
            detail="فترة غير صالحة — today, yesterday, week, month, year",
        )
    if employee_id is not None:
        if employee_id <= 0:
            raise HTTPException(status_code=400, detail="معرف الموظف غير صالح")
        if not db.query(Employee).filter(Employee.id == employee_id).first():
            raise HTTPException(status_code=404, detail="الموظف غير موجود")

    today = salon_now().date()

    # Short-TTL cache (owner + accountant polls). The settings version is in
    # the key because the payload embeds the monthly target: a settings save
    # bumps the version and must not hide behind a warm entry.
    try:
        _settings_row = db.query(BusinessSettings.version).first()
        _settings_version = int(_settings_row[0]) if _settings_row else 0
    except Exception:
        logger.debug("dashboard-stats: settings version unavailable", exc_info=True)
        _settings_version = 0
    cache_key = report_cache.make_key(
        "owner-dashboard-stats",
        effective_scope,
        employee_id or "",
        today.isoformat(),
        _settings_version,
    )
    cached = report_cache.get(cache_key)
    if cached is not None:
        response.headers["ETag"] = report_cache.etag_for(cached)
        return cached

    payload = build_dashboard_stats(db, effective_scope, employee_id, today=today)

    # 50s against the page's 60s poll: write-through invalidation clears
    # money commits immediately, so a longer TTL still cannot serve a stale
    # sale -- it only lets an unchanged period be answered from cache
    # between polls.
    report_cache.set(cache_key, payload, ttl_seconds=50)
    response.headers["ETag"] = report_cache.etag_for(payload)
    return payload

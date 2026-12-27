import csv
import io
import re
from datetime import date

from fastapi import APIRouter, Depends, Query, Response
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.api.deps import ensure_page_access, get_db, require_cashier_manager_owner
from app.core.config import settings
from app.core.rate_limit import rate_limit
from app.models.user import User
from app.schemas.activity_log import PaginatedActivityLogsRead, SuggestionCreate
from app.services.activity_log_service import list_activity_logs
from app.services.activity_service import log_activity

router = APIRouter(prefix="/activity-logs", tags=["Activity Logs"])

# Rate limiters for activity logs endpoints
rate_limit_activity_list = rate_limit(
    "activity_logs_list",
    max_requests=60,
    window_seconds=settings.RATE_LIMIT_WINDOW_SECONDS,
)

rate_limit_activity_export = rate_limit(
    "activity_logs_export",
    max_requests=10,
    window_seconds=settings.RATE_LIMIT_WINDOW_SECONDS,
)

rate_limit_activity_suggestion = rate_limit(
    "activity_logs_suggestion",
    max_requests=20,
    window_seconds=settings.RATE_LIMIT_WINDOW_SECONDS,
)


def _sanitize_csv_value(value: str) -> str:
    """Sanitize CSV cell to prevent formula injection (AL-09)."""
    if value and value[0] in ("=", "+", "-", "@"):
        return "'" + value
    return value


def _sanitize_description_for_role(description: str | None, current_user: User) -> str | None:
    """Redact PII from description for non-owner/admin/manager roles (AL-04)."""
    if description is None:
        return None
    if current_user.role in {"admin", "owner", "manager"}:
        return description
    # Redact phone numbers (Egyptian format patterns)
    desc = re.sub(r'\b01[0-9]{9}\b', '[مخفى]', description)
    # Redact IP addresses
    desc = re.sub(r'\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b', '[مخفى]', desc)
    # Redact User-Agent-like strings after "ua="
    desc = re.sub(r'ua=[^|\]]+', 'ua=[مخفى]', desc, flags=re.IGNORECASE)
    return desc


@router.get("", response_model=PaginatedActivityLogsRead, dependencies=[Depends(rate_limit_activity_list)])
def get_activity_logs(
    response: Response = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=200),
    action: str | None = Query(default=None),
    entity_type: str | None = Query(default=None),
    entity_id: int | None = Query(default=None),
    user_id: int | None = Query(default=None),
    search: str | None = Query(default=None),
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    # Keyset pagination parameters
    cursor: str | None = Query(default=None, description="Keyset pagination cursor (created_at|id)"),
    use_keyset: bool = Query(default=False, description="Use keyset pagination instead of offset-based"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    ensure_page_access(current_user, "/activity-logs")

    # Cashier scope: restrict to own logs only (AL-01)
    if current_user.role == "cashier":
        user_id = current_user.id

    data = list_activity_logs(
        db,
        page=page,
        page_size=page_size,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        user_id=user_id,
        search=search,
        start_date=start_date,
        end_date=end_date,
        cursor=cursor,
        use_keyset=use_keyset,
    )

    # Phase 2: also expose X-Total-Count header for consistency
    if response is not None:
        response.headers["X-Total-Count"] = str(data["total"])
        response.headers["X-Page-Size"] = str(data["page_size"])
        response.headers["X-Page"] = str(data["page"])
        # Add keyset pagination headers
        if data.get("next_cursor"):
            response.headers["X-Next-Cursor"] = data["next_cursor"]
        if data.get("has_next") is not None:
            response.headers["X-Has-Next"] = str(data["has_next"]).lower()

    return {
        "items": [
            {
                "id": row.id,
                "user_id": row.user_id,
                "user_name": row.user.full_name if row.user else None,
                "action": row.action,
                "entity_type": row.entity_type,
                "entity_id": row.entity_id,
                "description": _sanitize_description_for_role(row.description, current_user),
                "created_at": row.created_at,
            }
            for row in data["items"]
        ],
        "total": data["total"],
        "page": data["page"],
        "page_size": data["page_size"],
        "total_pages": data["total_pages"],
        "next_cursor": data.get("next_cursor"),
        "has_next": data.get("has_next", False),
    }


def _sanitize_description_for_role(description: str | None, current_user: User) -> str | None:
    """Redact PII from description for non-owner/admin/manager roles (AL-04)."""
    if description is None:
        return None
    if current_user.role in {"admin", "owner", "manager"}:
        return description
    # Redact phone numbers (Egyptian format patterns)
    desc = re.sub(r'\b01[0-9]{9}\b', '[مخفى]', description)
    # Redact IP addresses
    desc = re.sub(r'\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b', '[مخفى]', desc)
    # Redact User-Agent-like strings after "ua="
    desc = re.sub(r'ua=[^|\]]+', 'ua=[مخفى]', desc, flags=re.IGNORECASE)
    return desc


@router.post("/suggestions", status_code=201, dependencies=[Depends(rate_limit_activity_suggestion)])
def create_suggestion(
    payload: SuggestionCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    ensure_page_access(current_user, "/activity-logs")
    """Record a suggestion/feedback note from the security hub.

    Suggestions are audit-log entries (`action="suggestion"`, `entity_type="suggestion"`)
    so they inherit the append-only trail and the existing GET filter
    (`?action=suggestion`) — no separate storage to keep in sync.
    """
    description = f"[{payload.category}] {payload.message}"
    log = log_activity(
        db,
        user_id=getattr(current_user, "id", None),
        action="suggestion",
        entity_type="suggestion",
        description=description,
    )
    return {
        "id": log.id,
        "user_id": log.user_id,
        "user_name": current_user.full_name if current_user else None,
        "action": "suggestion",
        "entity_type": "suggestion",
        "description": description,
        "created_at": log.created_at,
    }


_EXPORT_LABELS = {
    "ar": {
        "headers": ["المستخدم", "الإجراء", "الكيان", "الوصف", "التوقيت"],
        "system_user": "مستخدم النظام",
        "actions": {
            "create": "إنشاء", "update": "تعديل", "delete": "حذف", "login": "دخول",
            "logout": "خروج", "cancel": "إلغاء", "refund": "استرداد", "discount": "خصم",
            "permission": "صلاحيات",
            "update_business_settings": "تعديل إعدادات المنشأة",
            "update_working_hours": "تعديل ساعات العمل",
            "publish_public_site": "نشر الموقع العام",
        },
        "entities": {
            "user": "مستخدم", "employee": "موظف", "customer": "عميل", "product": "منتج",
            "service": "خدمة", "invoice": "فاتورة", "expense": "مصروف",
            "appointment": "موعد", "businesssettings": "إعدادات المنشأة",
        },
    },
    "en": {
        "headers": ["User", "Action", "Entity", "Description", "Timestamp"],
        "system_user": "System user",
        "actions": {
            "create": "Create", "update": "Update", "delete": "Delete", "login": "Sign in",
            "logout": "Sign out", "cancel": "Cancel", "refund": "Refund", "discount": "Discount",
            "permission": "Permissions",
            "update_business_settings": "Business settings updated",
            "update_working_hours": "Working hours updated",
            "publish_public_site": "Public site published",
        },
        "entities": {
            "user": "User", "employee": "Employee", "customer": "Customer", "product": "Product",
            "service": "Service", "invoice": "Invoice", "expense": "Expense",
            "appointment": "Appointment", "businesssettings": "Business settings",
        },
    },
}

EXPORT_MAX_ROWS = 2000


@router.get("/export", dependencies=[Depends(rate_limit_activity_export)])
def export_activity_logs(
    locale: str = Query(default="ar"),
    action: str | None = Query(default=None),
    entity_type: str | None = Query(default=None),
    entity_id: int | None = Query(default=None),
    user_id: int | None = Query(default=None),
    search: str | None = Query(default=None),
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    """Server-side CSV export of the filtered activity log (one request).

    Replaces the frontend's page-by-page loop (up to 10 sequential calls).
    Capped at EXPORT_MAX_ROWS; when the filtered total exceeds the cap the
    `X-Export-Truncated` header tells the client to say so instead of
    presenting a partial file as complete.
    """
    ensure_page_access(current_user, "/activity-logs")

    # Cashier scope: restrict to own logs only (AL-01)
    if current_user.role == "cashier":
        user_id = current_user.id

    labels = _EXPORT_LABELS.get(locale if locale in _EXPORT_LABELS else "ar")

    data = list_activity_logs(
        db,
        page=1,
        page_size=EXPORT_MAX_ROWS,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        user_id=user_id,
        search=search,
        start_date=start_date,
        end_date=end_date,
    )
    rows = data["items"]
    total = data["total"]

    output = io.StringIO()
    output.write("\ufeff")
    writer = csv.writer(output)
    writer.writerow(labels["headers"])
    for row in rows:
        action_key = str(row.action or "").strip().lower()
        entity_key = str(row.entity_type or "").strip().lower()
        writer.writerow(
            [
                _sanitize_csv_value((row.user.full_name or row.user.username) if row.user else labels["system_user"]),
                _sanitize_csv_value(labels["actions"].get(action_key, str(row.action or "").replace("_", " "))),
                _sanitize_csv_value(labels["entities"].get(entity_key, str(row.entity_type or "").replace("_", " "))),
                _sanitize_csv_value(_sanitize_description_for_role((row.description or "").replace("\n", " "), current_user)),
                _sanitize_csv_value(row.created_at.isoformat() if row.created_at else ""),
            ]
        )

    from datetime import datetime as _dt

    filename = f"activity_logs_{_dt.now().date().isoformat()}.csv"
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-Export-Total": str(total),
            "X-Export-Truncated": "true" if total > len(rows) else "false",
        },
    )
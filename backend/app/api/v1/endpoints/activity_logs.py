import csv
import io
from datetime import date

from fastapi import APIRouter, Depends, Query, Response
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.api.deps import ensure_page_access, get_db, require_cashier_manager_owner
from app.models.user import User
from app.schemas.activity_log import PaginatedActivityLogsRead, SuggestionCreate
from app.services.activity_log_service import list_activity_logs
from app.services.activity_service import log_activity

router = APIRouter(prefix="/activity-logs", tags=["Activity Logs"])


@router.get("", response_model=PaginatedActivityLogsRead)
def get_activity_logs(
    response: Response = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=200),
    skip: int | None = Query(default=None),
    limit: int | None = Query(default=None),
    action: str | None = Query(default=None),
    entity_type: str | None = Query(default=None),
    user_id: int | None = Query(default=None),
    search: str | None = Query(default=None),
    start_date: date | None = Query(default=None),
    end_date: date | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    ensure_page_access(current_user, "/activity-logs")
    # Handle skip/limit if provided by frontend
    if skip is not None and limit is not None:
        page_size = limit
        page = (skip // limit) + 1

    data = list_activity_logs(
        db,
        page=page,
        page_size=page_size,
        action=action,
        entity_type=entity_type,
        user_id=user_id,
        search=search,
        start_date=start_date,
        end_date=end_date,
    )

    # Phase 2: also expose X-Total-Count header for consistency
    if response is not None:
        response.headers["X-Total-Count"] = str(data["total"])
        response.headers["X-Page-Size"] = str(data["page_size"])
        response.headers["X-Page"] = str(data["page"])

    return {
        "items": [
            {
                "id": row.id,
                "user_id": row.user_id,
                "user_name": row.user.full_name if row.user else None,
                "action": row.action,
                "entity_type": row.entity_type,
                "entity_id": row.entity_id,
                "description": row.description,
                "created_at": row.created_at,
            }
            for row in data["items"]
        ],
        "total": data["total"],
        "page": data["page"],
        "page_size": data["page_size"],
        "total_pages": data["total_pages"],
    }


@router.post("/suggestions", status_code=201)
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


@router.get("/export")
def export_activity_logs(
    locale: str = Query(default="ar"),
    action: str | None = Query(default=None),
    entity_type: str | None = Query(default=None),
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
    labels = _EXPORT_LABELS.get(locale if locale in _EXPORT_LABELS else "ar")

    data = list_activity_logs(
        db,
        page=1,
        page_size=EXPORT_MAX_ROWS,
        action=action,
        entity_type=entity_type,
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
                (row.user.full_name or row.user.username) if row.user else labels["system_user"],
                labels["actions"].get(action_key, str(row.action or "").replace("_", " ")),
                labels["entities"].get(entity_key, str(row.entity_type or "").replace("_", " ")),
                (row.description or "").replace("\n", " "),
                row.created_at.isoformat() if row.created_at else "",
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
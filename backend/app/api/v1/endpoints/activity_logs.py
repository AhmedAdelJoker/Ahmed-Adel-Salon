from datetime import date
from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.orm import Session

from app.api.deps import get_db, require_cashier_manager_owner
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
    _: User = Depends(require_cashier_manager_owner),
):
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
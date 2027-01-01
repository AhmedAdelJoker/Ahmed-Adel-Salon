from math import ceil
from datetime import datetime, time
from sqlalchemy import or_
from sqlalchemy.orm import Session, joinedload

from app.models.activity_log import ActivityLog


def log_activity(
    db: Session,
    *,
    user_id: int | None,
    action: str,
    entity_type: str | None = None,
    entity_id: str | None = None,
    description: str | None = None,
    commit: bool = True,
):
    item = ActivityLog(
        user_id=user_id,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        description=description,
    )
    db.add(item)
    if commit:
        db.commit()
        db.refresh(item)
    else:
        db.flush()
    return item


from typing import Optional, Tuple


def _parse_cursor(cursor: Optional[str]) -> Optional[Tuple[datetime, int]]:
    """Parse cursor string in format 'created_at_iso|id'."""
    if not cursor:
        return None
    try:
        created_at_str, id_str = cursor.split("|")
        created_at = datetime.fromisoformat(created_at_str)
        id_val = int(id_str)
        return (created_at, id_val)
    except (ValueError, AttributeError):
        return None


def _build_cursor(created_at: datetime, id_val: int) -> str:
    """Build cursor string in format 'created_at_iso|id'."""
    return f"{created_at.isoformat()}|{id_val}"


def list_activity_logs(
    db: Session,
    *,
    page: int = 1,
    page_size: int = 20,
    action: str | None = None,
    entity_type: str | None = None,
    entity_id: int | None = None,
    user_id: int | None = None,
    search: str | None = None,
    start_date=None,
    end_date=None,
    cursor: Optional[str] = None,  # Keyset pagination cursor
    use_keyset: bool = False,
):
    query = db.query(ActivityLog)

    if action:
        query = query.filter(ActivityLog.action == action)

    if entity_type:
        query = query.filter(ActivityLog.entity_type == entity_type)

    if entity_id is not None:
        query = query.filter(ActivityLog.entity_id == entity_id)

    if user_id:
        query = query.filter(ActivityLog.user_id == user_id)

    if start_date:
        query = query.filter(ActivityLog.created_at >= datetime.combine(start_date, time.min))

    if end_date:
        query = query.filter(ActivityLog.created_at <= datetime.combine(end_date, time.max))

    if search:
        # Escape LIKE wildcards in user input so `%`/`_` search literally
        # instead of widening the match (and force a full scan).
        escaped = (
            search.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        )
        value = f"%{escaped}%"
        query = query.filter(
            or_(
                ActivityLog.action.ilike(value, escape="\\"),
                ActivityLog.entity_type.ilike(value, escape="\\"),
                ActivityLog.entity_id.ilike(value, escape="\\"),
                ActivityLog.description.ilike(value, escape="\\"),
            )
        )

    # Apply cursor-based filtering for keyset pagination
    if use_keyset and cursor:
        cursor_data = _parse_cursor(cursor)
        if cursor_data:
            cursor_created_at, cursor_id = cursor_data
            # For descending order: we want rows where (created_at, id) < (cursor_created_at, cursor_id)
            # This is equivalent to: created_at < cursor_created_at OR (created_at = cursor_created_at AND id < cursor_id)
            query = query.filter(
                or_(
                    ActivityLog.created_at < cursor_created_at,
                    (ActivityLog.created_at == cursor_created_at) & (ActivityLog.id < cursor_id)
                )
            )

    # Always get total count for traditional pagination
    total = query.count()
    total_pages = max(ceil(total / page_size), 1)
    page = max(min(page, total_pages), 1)

    # Order by created_at DESC, id DESC for consistent keyset pagination
    query = query.order_by(ActivityLog.created_at.desc(), ActivityLog.id.desc())

    if use_keyset:
        # For keyset pagination, we fetch page_size + 1 to check if there's a next page
        rows = (
            query.options(joinedload(ActivityLog.user))
            .limit(page_size + 1)
            .all()
        )
        has_next = len(rows) > page_size
        if has_next:
            rows = rows[:page_size]
        # Build next cursor from last item
        next_cursor = None
        if rows and has_next:
            last_item = rows[-1]
            next_cursor = _build_cursor(last_item.created_at, last_item.id)
        
        return {
            "items": rows,
            "total": total,
            "page": 1,  # Not used in keyset pagination
            "page_size": page_size,
            "total_pages": 1,  # Not used in keyset pagination
            "next_cursor": next_cursor,
            "has_next": has_next,
        }
    else:
        # Traditional offset-based pagination
        rows = (
            query.options(joinedload(ActivityLog.user))
            .offset((page - 1) * page_size)
            .limit(page_size)
            .all()
        )

    return {
        "items": rows,
        "total": total,
        "page": page,
        "page_size": page_size,
        "total_pages": total_pages,
    }
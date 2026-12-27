from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class ActivityLogRead(BaseModel):
    id: int
    action: str
    entity_type: str | None = None
    # Legacy rows (pre-fix writers) stored non-numeric keys such as a month
    # string ("2026-10") in this integer column — SQLite's type affinity
    # allowed it, and one such row then 500'd the whole audit listing.
    # Accept text so history stays readable; new writers pass real ids.
    entity_id: int | str | None = None
    description: str | None = None
    created_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


class PaginatedActivityLogsRead(BaseModel):
    items: list[ActivityLogRead] = []
    total: int = 0
    page: int = 1
    page_size: int = 20
    total_pages: int = 1
    # Keyset pagination fields
    next_cursor: str | None = None
    has_next: bool = False


class SuggestionCreate(BaseModel):
    """An owner/manager suggestion submitted from the security hub.

    Stored as an activity log (`action="suggestion"`) so it lands in the same
    append-only audit trail the security hub already reads — no new table, no
    new migration.
    """

    category: str = Field(min_length=1, max_length=40)
    message: str = Field(min_length=3, max_length=2000)
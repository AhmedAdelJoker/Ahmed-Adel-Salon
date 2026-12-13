from datetime import datetime
from typing import Any, Optional

from pydantic import BaseModel, ConfigDict, Field

VALID_KINDS = (
    "reports",
    "expenses",
    "payroll",
    # Role dashboards (owner cockpit + accountant centre period views).
    "dashboards",
    # Front-desk surfaces (section 7.3 saved views): same per-user store.
    "invoices",
    "bookings",
    "customers",
    "customers_archive",
    "appointments",
    # HR roster filter sets (per-user, mirrors the localStorage v1 shape).
    "hr_roster",
    # Approval center: queue + search + order + overdue, per user.
    "approvals",
    # Attendance page: area/sub-tab + date window + employee search, per user.
    "attendance",
    # Financial reports page: tab + period + preset, per user.
    "financial_report",
    # Cashbox: tab + unified scope + ledger filters, per user.
    "cashbox",
)


class SavedViewCreate(BaseModel):
    kind: str = Field(default="reports", max_length=30)
    name: str = Field(min_length=1, max_length=120)
    payload: dict[str, Any] = Field(default_factory=dict)


class SavedViewUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    payload: Optional[dict[str, Any]] = None


class SavedViewRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    kind: str
    name: str
    payload: dict[str, Any]
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None

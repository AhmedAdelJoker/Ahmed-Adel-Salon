import json
from datetime import datetime
from typing import Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator

VALID_FREQUENCIES = ("daily", "weekly", "monthly")
VALID_CHANNELS = ("notification", "whatsapp", "both")
VALID_REPORT_TYPES = ("financial_summary", "payroll_archive")


def _parse_export_params(value):
    """Stored as JSON text; exposed as a dict (null when unset)."""
    if value is None or isinstance(value, dict):
        return value
    if isinstance(value, str):
        try:
            parsed = json.loads(value)
            return parsed if isinstance(parsed, dict) else None
        except (TypeError, ValueError):
            return None
    return None


class ReportScheduleCreate(BaseModel):
    name: Optional[str] = Field(default="التقرير المالي الدوري", max_length=255)
    frequency: str = Field(default="daily", max_length=20)
    channel: str = Field(default="notification", max_length=20)
    target_phone: Optional[str] = Field(default=None, max_length=30)
    is_active: bool = True
    report_type: str = Field(default="financial_summary", max_length=20)
    export_params: Optional[dict] = None


class ReportScheduleUpdate(BaseModel):
    name: Optional[str] = Field(default=None, max_length=255)
    frequency: Optional[str] = Field(default=None, max_length=20)
    channel: Optional[str] = Field(default=None, max_length=20)
    target_phone: Optional[str] = Field(default=None, max_length=30)
    is_active: Optional[bool] = None
    report_type: Optional[str] = Field(default=None, max_length=20)
    export_params: Optional[dict] = None


class ReportScheduleRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    frequency: str
    channel: str
    target_phone: Optional[str] = None
    is_active: bool
    report_type: str = "financial_summary"
    export_params: Optional[dict] = None
    last_run_at: Optional[datetime] = None
    next_run_at: Optional[datetime] = None
    last_status: str = "never"
    last_summary: Optional[str] = None
    last_pdf_url: Optional[str] = None
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None

    _parse_params = field_validator("export_params", mode="before")(_parse_export_params)

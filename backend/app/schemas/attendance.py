"""Attendance request contracts (typed bodies for the barber-presence API).

Deliberately behavior-preserving: fields are typed for coercion/OpenAPI,
while the endpoints keep their existing manual business validation and
its exact status codes/messages (400/404/409/422 cases pinned by tests).
"""

import datetime as _datetime
from datetime import date
from typing import Optional

from pydantic import BaseModel


class CorrectPunchRequest(BaseModel):
    status_type: Optional[str] = None
    status: Optional[str] = None
    timestamp: Optional[str] = None
    late_reason: Optional[str] = None
    reason: str


class WorkingHoursUpdateRequest(BaseModel):
    working_hours: Optional[dict] = None
    late_threshold: Optional[int] = None
    late_penalty_per_minute: Optional[float] = None
    auto_penalty_enabled: Optional[bool] = None
    penalty_cancel_pin: Optional[str] = None


class CreateLeaveRequest(BaseModel):
    employee_id: Optional[int] = None
    type: Optional[str] = None
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    reason: Optional[str] = None


class LeaveStatusUpdateRequest(BaseModel):
    status: Optional[str] = None


class ManualPenaltyRequest(BaseModel):
    employee_id: Optional[int] = None
    # Qualified name: a field literally called `date` otherwise shadows the
    # `date` type during annotation resolution and validates as None-only.
    date: Optional[_datetime.date] = None
    late_minutes: Optional[int] = None
    penalty_amount: Optional[float] = None
    reason: Optional[str] = None


class ComputeAbsenceRequest(BaseModel):
    month: Optional[str] = None


class PenaltyPatchRequest(BaseModel):
    amount: Optional[float] = None
    is_excused: Optional[bool] = None
    pin: Optional[str] = None

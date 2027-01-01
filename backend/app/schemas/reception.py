"""Response contract for the reception day board.

The endpoint previously returned a bare dict: no response_model meant the
payload shape was whatever the function happened to build, and the frontend
had to guess (it flattened `columns` back into a list and re-derived counts,
while the server-sent counts went unused). These models pin the contract so
both sides evolve together.
"""

from datetime import datetime
from typing import Optional

from pydantic import BaseModel

from app.schemas.appointment import AppointmentRead


class WalkInQueueEntryRead(BaseModel):
    id: int
    ticket_no: str
    status: str
    customer_id: Optional[int] = None
    customer_name: Optional[str] = None
    customer_phone: Optional[str] = None
    service_id: Optional[int] = None
    service_name: Optional[str] = None
    requested_employee_id: Optional[int] = None
    requested_employee_name: Optional[str] = None
    assigned_employee_id: Optional[int] = None
    assigned_employee_name: Optional[str] = None
    arrived_at: Optional[datetime] = None
    estimated_wait_minutes: Optional[int] = None


class ReceptionBoardCounts(BaseModel):
    total: int = 0
    waiting: int = 0
    in_service: int = 0
    review: int = 0
    cashier: int = 0
    done: int = 0
    cancelled: int = 0
    other: int = 0
    # Estimated (not collected) value of today's done appointments.
    done_estimated_total: float = 0.0


class ReceptionBoardRead(BaseModel):
    date: str
    columns: dict[str, list[AppointmentRead]]
    counts: ReceptionBoardCounts
    appointments: list[AppointmentRead]
    queue: list[WalkInQueueEntryRead]

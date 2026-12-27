from datetime import date, time, datetime
from decimal import Decimal
from typing import Optional, List, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.core.employee_rules import phone_error
from app.models.customer import normalize_phone as normalize_customer_phone

# Mirrors ck_appointments_booking_source: anything else is a typo, and letting
# it reach the CHECK turned a client mistake into an opaque 500.
BOOKING_SOURCES = ("shop", "online", "walk_in")


def validate_booking_source(value):
    if value is None:
        return value
    normalized = str(value).strip().lower()
    if normalized not in BOOKING_SOURCES:
        raise ValueError(
            "مصدر الحجز غير صالح. القيم المسموحة: shop, online, walk_in"
        )
    return normalized


class AppointmentServiceItemCreate(BaseModel):
    service_id: int
    quantity: int = Field(default=1, ge=1)


class AppointmentServiceItemRead(BaseModel):
    id: int
    appointment_id: int
    service_id: Optional[int] = None
    service_name_snapshot: str
    price_snapshot: Decimal
    duration_snapshot_minutes: int
    quantity: int
    is_active: bool
    is_changed: bool
    change_note: Optional[str] = None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class AppointmentCreate(BaseModel):
    customer_id: int
    barber_id: int
    appointment_date: date
    appointment_time: time
    notes: Optional[str] = None
    booking_source: Optional[str] = "shop"
    services: List[AppointmentServiceItemCreate] = Field(..., min_length=1)

    @field_validator("appointment_time", mode="before")
    @classmethod
    def parse_time(cls, v):
        if isinstance(v, str):
            if len(v) == 5: # HH:MM
                return f"{v}:00"
        return v

    @field_validator("booking_source")
    @classmethod
    def validate_booking_source(cls, v):
        return validate_booking_source(v)

class AppointmentUpdate(BaseModel):
    customer_id: int
    barber_id: int
    appointment_date: date
    appointment_time: time
    notes: Optional[str] = None
    booking_source: Optional[str] = "shop"
    services: List[AppointmentServiceItemCreate]
    # Optimistic-locking expectation: the version the client read. When
    # provided and stale, the update is rejected with 409
    # APPOINTMENT_VERSION_CONFLICT instead of overwriting a concurrent edit.
    version: Optional[int] = None

    @field_validator("appointment_time", mode="before")
    @classmethod
    def parse_time(cls, v):
        if isinstance(v, str):
            if len(v) == 5: # HH:MM
                return f"{v}:00"
        return v

    @field_validator("booking_source")
    @classmethod
    def validate_booking_source(cls, v):
        return validate_booking_source(v)


class AppointmentMovePayload(BaseModel):
    barber_id: Optional[int] = None
    appointment_date: Optional[date] = None
    appointment_time: Optional[time] = None
    status: Optional[str] = None


class AppointmentStatusUpdate(BaseModel):
    status: str
    cancellation_reason: Optional[str] = None
    # Optimistic-locking expectation (see AppointmentUpdate.version).
    version: Optional[int] = None


class AppointmentStatusHistoryRead(BaseModel):
    """One row of the status audit trail, as shown in the reception
    details drawer timeline. `changed_by_name` is resolved server-side so
    the frontend never needs a second users lookup per row."""

    id: int
    appointment_id: int
    from_status: Optional[str] = None
    to_status: str
    changed_by_user_id: Optional[int] = None
    changed_by_name: Optional[str] = None
    source: Optional[str] = None
    reason: Optional[str] = None
    created_at: datetime


class AppointmentAssignBarberPayload(BaseModel):
    employee_id: int
    # Optimistic-locking expectation (see AppointmentUpdate.version).
    version: Optional[int] = None


class AppointmentFastWalkinCreate(BaseModel):
    phone: Optional[str] = Field(None, min_length=5, max_length=30)
    first_name: Optional[str] = Field(None, max_length=100)
    customer_id: Optional[int] = None
    service_id: Optional[int] = None
    service_ids: Optional[List[int]] = None
    employee_id: Optional[int] = None
    appointment_date: Optional[str] = None
    appointment_time: Optional[str] = None
    notes: Optional[str] = None
    # A fast walk-in IS a walk-in unless the caller says otherwise.
    booking_source: Optional[str] = "walk_in"

    @field_validator("phone")
    @classmethod
    def validate_phone(cls, v):
        """Same identity rules the customer record and the search use.

        The form used to be the only validator (a narrow Egyptian-mobile
        regex), so a number stored as `+20...` could be found by the phone
        search but never submitted. The server now folds the number to its
        canonical digits and applies the project-wide dialability rule, which
        is what actually gets persisted.
        """
        if v is None or not str(v).strip():
            return v
        normalized = normalize_customer_phone(v)
        reason = phone_error(normalized)
        if reason:
            raise ValueError(reason)
        return normalized

    @field_validator("booking_source")
    @classmethod
    def validate_booking_source(cls, v):
        return validate_booking_source(v)


class AppointmentRead(BaseModel):
    id: int
    customer_id: int
    barber_id: int
    appointment_date: date
    appointment_time: time
    status: str
    notes: Optional[str] = None
    cancellation_reason: Optional[str] = None
    booking_source: Optional[str] = "shop"
    total_estimated_price: Decimal
    total_estimated_duration_minutes: int
    version: int = 1
    confirmation_sent: bool
    reminder_24h_sent: bool
    reminder_2h_sent: bool
    created_at: datetime
    updated_at: datetime
    # Arrival / service-start stamps: the reception board measures waiting
    # and service time from these, not from updated_at or the booked slot.
    started_at: Optional[datetime] = None
    checked_in_at: Optional[datetime] = None

    customer_name: Optional[str] = None
    customer_phone: Optional[str] = None
    barber_name: Optional[str] = None

    services: List[AppointmentServiceItemRead] = []

    model_config = ConfigDict(from_attributes=True)


class BarberAppointmentStats(BaseModel):
    total: int = 0
    in_progress: int = 0
    ready_for_payment: int = 0
    completed: int = 0
    cancelled: int = 0
    invoiced: int = 0


class BarberAppointmentsResponse(BaseModel):
    employee_id: Optional[int] = None
    employee_name: str
    barber: Optional[dict] = None
    appointments: List[AppointmentRead] = []
    stats: BarberAppointmentStats


class AppointmentSummary(BaseModel):
    """Aggregate counts for the board KPI strip (`GET /appointments/summary`).

    The vocabulary mirrors the board: `waiting` = pending/confirmed/waiting,
    `at_reception` = the in-service family, `cancelled` includes
    auto-cancelled, and `late` = today's still-open slots past their time.
    """

    total: int = 0
    by_status: dict[str, int] = {}
    online: int = 0
    waiting: int = 0
    at_reception: int = 0
    cancelled: int = 0
    late: int = 0
    # Whole-salon capacity for a concrete range (None for "all" or ranges
    # too wide to be meaningful). Chair-minutes from real working hours ×
    # active service providers, against the estimated minutes booked.
    capacity_minutes: Optional[int] = None
    booked_minutes: Optional[int] = None
    utilization_percent: Optional[int] = None


class AppointmentListEnvelope(BaseModel):
    """`GET /appointments?envelope=true` response.

    The list endpoint historically returned a bare array with pagination in
    `X-Total-Count`/`X-Page` headers, while newer modules (cashbox) use this
    envelope. Opt-in keeps every existing caller working while clients migrate
    one at a time; the legacy headers stay on the response either way.
    """

    items: List[AppointmentRead] = []
    total: int = 0
    page: int = 1
    page_size: int = 100
    total_pages: int = 0


class AppointmentBulkActionRequest(BaseModel):
    """Multi-select action from the board.

    Capped at 100 rows so one request cannot hold a write transaction open on
    the whole table; the UI selects what is on screen.
    """

    ids: List[int] = Field(..., min_length=1, max_length=100)
    action: Literal["activate", "cancel"]
    reason: Optional[str] = None


class BulkActionSkip(BaseModel):
    id: int
    code: str
    message: str


class AppointmentBulkActionResponse(BaseModel):
    updated: List[int] = []
    skipped: List[BulkActionSkip] = []


class HourBucket(BaseModel):
    hour: int
    count: int


class NamedCount(BaseModel):
    name: str
    count: int


class AppointmentAnalytics(BaseModel):
    """Range-scoped operational analytics for the appointments board.

    `no_show_rate` is over all appointments in range (not only attended ones),
    matching how the owner reads the KPI. `estimated_revenue` excludes
    cancelled/no-show rows.
    """

    total: int = 0
    by_status: dict[str, int] = {}
    completed: int = 0
    cancelled: int = 0
    no_show: int = 0
    no_show_rate: float = 0
    estimated_revenue: Decimal = Decimal("0")
    peak_hours: List[HourBucket] = []
    top_services: List[NamedCount] = []
    barber_load: List[NamedCount] = []


class AppointmentTemplate(BaseModel):
    """One saved service bundle for the booking dialog."""

    id: str = Field(..., min_length=1, max_length=64)
    name: str = Field(..., min_length=1, max_length=80)
    service_ids: List[int] = Field(default_factory=list, max_length=50)
    notes: Optional[str] = Field(None, max_length=255)


class AppointmentTemplateList(BaseModel):
    items: List[AppointmentTemplate] = Field(default_factory=list)
    # Optimistic-locking token for PUT /appointments/templates: a hash of the
    # stored bundle list returned by GET. No migration: the version is derived
    # from the JSON already stored on business_settings. Optional so older
    # clients keep the previous last-writer-wins behaviour.
    version: Optional[str] = None

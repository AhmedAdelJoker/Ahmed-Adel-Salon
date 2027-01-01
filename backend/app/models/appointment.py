from sqlalchemy import (
    Column,
    Index,
    Integer,
    String,
    Date,
    Time,
    Text,
    Numeric,
    Boolean,
    DateTime,
    ForeignKey,
    CheckConstraint,
    text,
)
from sqlalchemy.sql import func
from sqlalchemy.orm import relationship

from app.db.base_class import Base


class Appointment(Base):
    __tablename__ = "appointments"
    __table_args__ = (
        Index("ix_appointments_barber_date", "barber_id", "appointment_date"),
        Index("ix_appointments_barber_date_status", "barber_id", "appointment_date", "status"),
        # A barber cannot be in two chairs at once, and until now the only thing
        # standing between two simultaneous `POST /public/booking` calls and a
        # double booking was a Python query that read the busy list, decided the
        # slot was free, and then inserted. Both requests read, both decided
        # "free", both inserted.
        #
        # Partial, over exactly the statuses `holds_barber_time()` counts as
        # busy, so a cancelled booking does not keep occupying the index it
        # freed — and so the constraint and the availability query can never
        # disagree about which rows they cover.
        #
        # This catches the same-start-time collision on both engines. It cannot
        # express "these two intervals overlap", which needs an exclusion
        # constraint with a gist index; the overlap case stays with the
        # scheduler plus the row lock taken before it.
        # Canonical status vocabulary (migration b9f1d5e6b7c2): the values in
        # `app.core.booking_enums.AppointmentStatus` plus `no_show`, which
        # `app.core.booking_status.RELEASED_BOOKING_STATUSES` and the partial
        # unique index below treat as a stored terminal status. Synonyms such
        # as `in-service` / `ready_for_pos` / `paid` are backfilled to these
        # values by the migration and rejected here from then on.
        CheckConstraint(
            "status IN ('pending', 'confirmed', 'waiting', 'in_progress', "
            "'completed', 'ready_for_payment', 'done', 'cancelled', "
            "'auto_cancelled', 'no_show')",
            name="ck_appointments_status",
        ),
        # Booking origin vocabulary: every writer stores one of these
        # (shop = desk-created, online = public booking, walk_in = queue
        # conversion); anything else is a typo that reports would miss.
        CheckConstraint(
            "booking_source IS NULL OR booking_source IN ('shop', 'online', 'walk_in')",
            name="ck_appointments_booking_source",
        ),
        # Day view / auto-cancel sweep and per-customer history. Created by
        # migration c4d7e9f1a3b5 on migrated databases; declared here for
        # `create_all` parity.
        Index(
            "ix_appointments_date_status_barber",
            "appointment_date",
            "status",
            "barber_id",
        ),
        Index(
            "ix_appointments_customer_date",
            "customer_id",
            "appointment_date",
        ),
        Index(
            "uq_appointments_barber_slot",
            "barber_id",
            "appointment_date",
            "appointment_time",
            unique=True,
            sqlite_where=text("status NOT IN ('cancelled', 'auto_cancelled', 'no_show')"),
            postgresql_where=text("status NOT IN ('cancelled', 'auto_cancelled', 'no_show')"),
        ),
    )

    id = Column(Integer, primary_key=True, index=True)

    # No single-column indexes here: the composites in __table_args__
    # (barber_date, date_status_barber, customer_date) lead with these
    # columns already. The former ix_appointments_customer /
    # ix_appointments_time singles were dropped by migration.
    customer_id = Column(Integer, ForeignKey("customers.customer_id"), nullable=False)
    barber_id = Column(Integer, ForeignKey("employees.id"), nullable=False)

    appointment_date = Column(Date, nullable=False)
    appointment_time = Column(Time, nullable=False)

    status = Column(String(30), nullable=False, default="pending", index=True)
    notes = Column(Text, nullable=True)
    cancellation_reason = Column(Text, nullable=True)

    # When the barber actually began the service.
    #
    # The workstation's service timer is reconstructed from this, so without it
    # a page refresh mid-cut reset the timer to zero and the barber lost track
    # of how long they had been working. It is set on the transition into
    # `in-service` and never cleared, so it stays truthful as a record of when
    # work started even if the appointment later moves on.
    started_at = Column(DateTime(timezone=True), nullable=True)

    # Barber workstation service timer -- pause state (BWS-05).
    #
    # `started_at` alone can only say when work began; it cannot say whether the
    # clock is counting right now. The pause button used to flip a React state
    # variable, so a reload (or the 30s queue refetch) rebuilt the elapsed time
    # from `started_at` and the pause vanished: the barber was shown a timer that
    # had silently swallowed the minutes they had stepped away.
    #
    # Invariant: `timer_paused_at` is set **iff** the timer is not running.
    #   * `timer_paused_at IS NULL` and `started_at IS NOT NULL` -> counting.
    #   * `timer_paused_at IS NOT NULL` -> frozen at the pause instant.
    #   * both NULL -> the service never started.
    # Paused wall time is not lost, it is *accumulated* into
    # `timer_paused_ms`, because a barber may pause several times in one
    # service and every one of those stretches must come off the total.
    timer_paused_at = Column(DateTime(timezone=True), nullable=True)

    # Milliseconds spent paused, summed over every pause of this appointment.
    # Floor-rounded on resume: it is a duration, not a money amount, so a
    # truncated millisecond is noise rather than an error, and keeping it an
    # integer means the frontend never has to reconcile float drift across
    # several pause/resume cycles.
    timer_paused_ms = Column(Integer, nullable=False, default=0, server_default="0")

    # When the customer actually arrived / was checked in at reception.
    # The board's waiting-time badge must measure from arrival, not from the
    # scheduled slot: a 10:00 booking who arrives at 10:25 has waited 0
    # minutes at 10:25, not 25. Set on the transition into `waiting`.
    checked_in_at = Column(DateTime(timezone=True), nullable=True)

    # Optimistic-locking counter: starts at 1, incremented by every
    # mutation path. Staff endpoints optionally require the version the
    # client read and 409 on a mismatch (APPOINTMENT_VERSION_CONFLICT).
    version = Column(Integer, nullable=False, default=1, server_default="1")

    total_estimated_price = Column(Numeric(10, 2), nullable=False, default=0)
    total_estimated_duration_minutes = Column(Integer, nullable=False, default=0)

    confirmation_sent = Column(Boolean, nullable=False, default=False)
    reminder_24h_sent = Column(Boolean, nullable=False, default=False)
    reminder_2h_sent = Column(Boolean, nullable=False, default=False)

    converted_to_session = Column(Boolean, nullable=False, default=False)
    session_id = Column(
        Integer,
        ForeignKey(
            "service_sessions.id",
            name="fk_appointments_session_id_service_sessions",
            use_alter=True,
        ),
        nullable=True,
    )

    created_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    updated_by_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    booking_source = Column(String(50), default="shop") # 'shop' or 'online'

    customer = relationship("Customer", back_populates="appointments")
    barber = relationship("Employee", back_populates="appointments")

    services = relationship(
        "AppointmentService",
        back_populates="appointment",
        cascade="all, delete-orphan",
    )

    created_by_user = relationship("User", foreign_keys=[created_by_user_id])
    updated_by_user = relationship("User", foreign_keys=[updated_by_user_id])

    invoices = relationship("Invoice", back_populates="appointment")

    # Two FK paths join appointments/service_sessions (this side's
    # session_id and the session's appointment_id); name ours explicitly.
    sessions = relationship(
        "ServiceSession", back_populates="appointment", foreign_keys=[session_id]
    )
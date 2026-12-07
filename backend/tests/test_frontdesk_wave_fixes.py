"""Frontdesk six-pages plan — wave 1/2 fixes (2026-12-06).

Covers the remaining backend/DB items from
docs/reports/2026-12-05-frontdesk-six-pages-audit-ar.md §5/§6/§8:
fast-walkin provider filter + busy 409, PATCH status canonicalization and
transition guard, accountant write-gate on issue-invoice, /bookings server
filters, phone-normalized customer search + invoice lookup, merge
repointing loyalty/cash rows, invoice money CHECK constraints, the
reception aggregate endpoint, invalid invoice month, and the runtime
schema head gate.
"""

from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal

import pytest
from sqlalchemy.exc import IntegrityError

from app.core.clock import salon_now
from app.models.appointment import Appointment
from app.models.cash_transaction import CashTransaction
from app.models.employee import Employee
from app.models.invoice import Invoice
from app.models.invoice_item import InvoiceItem
from app.models.loyalty_ledger import LoyaltyLedgerEntry
from app.models.walk_in_queue import WalkInQueue
from tests.helpers import auth_headers, make_user
from tests.test_appointments import _seed_barber, _seed_service
from tests.test_dashboard import _seed_customer


def _seed_employee(db_session, name, phone, job_title):
    employee = Employee(full_name=name, phone_primary=phone, job_title=job_title)
    db_session.add(employee)
    db_session.commit()
    db_session.refresh(employee)
    return employee


def _seed_appointment(db_session, customer, barber, appt_date, appt_time, status="waiting", duration=30):
    hour, minute = (int(part) for part in appt_time.split(":"))
    appointment = Appointment(
        customer_id=customer.customer_id,
        barber_id=barber.id,
        appointment_date=appt_date,
        appointment_time=time(hour, minute),
        status=status,
        total_estimated_price=Decimal("100"),
        total_estimated_duration_minutes=duration,
    )
    db_session.add(appointment)
    db_session.commit()
    db_session.refresh(appointment)
    return appointment


def _today():
    return salon_now().date()


# --- fast-walkin ----------------------------------------------------------


def test_fast_walkin_auto_assign_skips_non_providers(client, db_session):
    make_user(db_session)
    # Seeded first on purpose: the old "any active employee" query could
    # hand the walk-in to the cashier roster row.
    _seed_employee(db_session, "Cashier One", "01001110001", "cashier")
    barber = _seed_barber(db_session)
    service = _seed_service(db_session)

    resp = client.post(
        "/api/v1/appointments/fast-walkin",
        json={
            "first_name": "Walk In",
            "phone": "01008009001",
            "service_ids": [service.id],
            "appointment_time": "14:00",
        },
        headers=auth_headers(client),
    )
    assert resp.status_code == 201, resp.text
    assert resp.json()["barber_id"] == barber.id


def test_fast_walkin_all_busy_returns_409(client, db_session):
    make_user(db_session)
    barber = _seed_barber(db_session)
    service = _seed_service(db_session)
    customer = _seed_customer(db_session, phone="01008009002")
    _seed_appointment(db_session, customer, barber, _today(), "14:00", duration=60)

    resp = client.post(
        "/api/v1/appointments/fast-walkin",
        json={
            "first_name": "Walk In",
            "phone": "01008009003",
            "service_ids": [service.id],
            "appointment_time": "14:30",
        },
        headers=auth_headers(client),
    )
    # Previously this silently double-booked the first barber.
    assert resp.status_code == 409, resp.text


# --- PATCH appointment status --------------------------------------------


def test_patch_appointment_canonicalizes_status_alias(client, db_session):
    make_user(db_session)
    barber = _seed_barber(db_session)
    customer = _seed_customer(db_session, phone="01008009004")
    appointment = _seed_appointment(
        db_session, customer, barber, _today() + timedelta(days=1), "10:00"
    )

    resp = client.patch(
        f"/api/v1/appointments/{appointment.id}",
        json={"status": "in-service"},
        headers=auth_headers(client),
    )
    assert resp.status_code == 200, resp.text
    db_session.refresh(appointment)
    assert appointment.status == "in_progress"


def test_patch_appointment_blocks_reopening_done(client, db_session):
    make_user(db_session)
    barber = _seed_barber(db_session)
    customer = _seed_customer(db_session, phone="01008009005")
    appointment = _seed_appointment(
        db_session, customer, barber, _today() + timedelta(days=1), "10:00", status="done"
    )

    resp = client.patch(
        f"/api/v1/appointments/{appointment.id}",
        json={"status": "waiting"},
        headers=auth_headers(client),
    )
    assert resp.status_code == 409, resp.text


# --- accountant write gate -------------------------------------------------


def test_issue_invoice_forbidden_for_accountant(client, db_session):
    make_user(db_session, username="acct1", role="accountant")
    barber = _seed_barber(db_session)
    customer = _seed_customer(db_session, phone="01008009006")
    appointment = _seed_appointment(
        db_session, customer, barber, _today() + timedelta(days=1), "10:00"
    )

    resp = client.post(
        f"/api/v1/appointments/{appointment.id}/issue-invoice",
        headers=auth_headers(client, username="acct1"),
    )
    assert resp.status_code == 403, resp.text


# --- /bookings server filters ---------------------------------------------


def test_bookings_list_server_filters(client, db_session):
    make_user(db_session)
    barber = _seed_barber(db_session)
    other_barber = _seed_employee(db_session, "Barber Two", "01001110002", "barber")
    sara = _seed_customer(db_session, first_name="Sara", phone="01008009007")
    omar = _seed_customer(db_session, first_name="Omar", phone="01008009008")
    wanted = _seed_appointment(db_session, sara, barber, _today(), "10:00", status="waiting")
    sara_other_barber = _seed_appointment(db_session, sara, other_barber, _today(), "11:00", status="waiting")
    omar_same_barber = _seed_appointment(db_session, omar, barber, _today(), "12:00", status="waiting")
    sara_done = _seed_appointment(db_session, sara, barber, _today(), "13:00", status="done")

    headers = auth_headers(client)
    resp = client.get(
        "/api/v1/bookings",
        params={"status": "waiting", "barber_id": barber.id},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    # Default sort is id desc; both of this barber's waiting bookings match.
    assert [row["id"] for row in resp.json()] == [omar_same_barber.id, wanted.id]
    assert resp.headers.get("x-total-count") == "2"

    resp = client.get("/api/v1/bookings", params={"q": "Sara"}, headers=headers)
    assert resp.status_code == 200, resp.text
    assert {row["id"] for row in resp.json()} == {
        wanted.id,
        sara_other_barber.id,
        sara_done.id,
    }


# --- customers search + invoice lookup normalization ----------------------


def test_customers_search_normalizes_international_phone(client, db_session):
    make_user(db_session)
    customer = _seed_customer(db_session, phone="+201001234567")

    resp = client.get(
        "/api/v1/customers/search",
        params={"phone": "01001234567"},
        headers=auth_headers(client),
    )
    assert resp.status_code == 200, resp.text
    assert [row["customer_id"] for row in resp.json()] == [customer.customer_id]

    resp = client.get(
        "/api/v1/customers/search",
        params={"phone": "201001234567"},
        headers=auth_headers(client),
    )
    assert [row["customer_id"] for row in resp.json()] == [customer.customer_id]


def test_invoice_lookup_resolves_international_phone(client, db_session):
    make_user(db_session)
    existing = _seed_customer(db_session, phone="01007776655")
    service = _seed_service(db_session)
    barber = _seed_barber(db_session)

    resp = client.post(
        "/api/v1/invoices/manual",
        json={
            "customer_name": "Typed Name Here",
            "customer_phone": "+201007776655",
            "payment_method": "cash",
            "items": [
                {
                    "item_type": "service",
                    "service_id": service.id,
                    "quantity": 1,
                    "employee_id": barber.id,
                    "unit_price": "100",
                }
            ],
        },
        headers=auth_headers(client),
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["customer_id"] == existing.customer_id


# --- merge repointing ------------------------------------------------------


def test_merge_repoints_loyalty_and_cash_rows(client, db_session):
    make_user(db_session, username="owner1", role="owner")
    source = _seed_customer(db_session, first_name="Source", phone="01008009009")
    target = _seed_customer(db_session, first_name="Target", phone="01008009010")
    entry = LoyaltyLedgerEntry(
        customer_id=source.customer_id, entry_type="earn", points=Decimal("10")
    )
    cash = CashTransaction(
        customer_id=source.customer_id,
        direction="in",
        type="invoice_payment",
        amount=Decimal("50"),
    )
    db_session.add_all([entry, cash])
    db_session.commit()

    resp = client.post(
        f"/api/v1/customers/{source.customer_id}/merge",
        json={"target_customer_id": target.customer_id},
        headers=auth_headers(client, username="owner1"),
    )
    assert resp.status_code == 200, resp.text
    db_session.refresh(entry)
    db_session.refresh(cash)
    assert entry.customer_id == target.customer_id
    assert cash.customer_id == target.customer_id


# --- money CHECK constraints ----------------------------------------------


def test_invoice_money_check_constraints(client, db_session):
    customer = _seed_customer(db_session, phone="01008009011")
    valid = Invoice(
        invoice_no="INV-TEST-VALID",
        customer_id=customer.customer_id,
        subtotal_amount=Decimal("10"),
        total_amount=Decimal("10"),
    )
    db_session.add(valid)
    db_session.commit()
    db_session.refresh(valid)

    db_session.add(
        Invoice(
            invoice_no="INV-TEST-NEG",
            customer_id=customer.customer_id,
            total_amount=Decimal("-1"),
        )
    )
    with pytest.raises(IntegrityError):
        db_session.flush()
    db_session.rollback()

    db_session.add(
        InvoiceItem(invoice_id=valid.id, service_name="Cut", quantity=0, unit_price=Decimal("10"))
    )
    with pytest.raises(IntegrityError):
        db_session.flush()
    db_session.rollback()


# --- reception aggregate ---------------------------------------------------


def test_reception_board_aggregate(client, db_session):
    make_user(db_session)
    barber = _seed_barber(db_session)
    customer = _seed_customer(db_session, phone="01008009012")
    today = _today()
    for index, status in enumerate(
        ["waiting", "in_progress", "completed", "ready_for_payment", "done", "cancelled"]
    ):
        _seed_appointment(
            db_session, customer, barber, today, f"{10 + index:02d}:00", status=status
        )
    db_session.add(
        WalkInQueue(
            customer_id=customer.customer_id,
            ticket_no="W-TEST-1",
            status="waiting",
            arrived_at=datetime.now(timezone.utc),
        )
    )
    db_session.commit()

    resp = client.get("/api/v1/reception/board", headers=auth_headers(client))
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["date"] == today.isoformat()
    assert body["counts"]["waiting"] == 1
    assert body["counts"]["in_service"] == 1
    assert body["counts"]["review"] == 1
    assert body["counts"]["cashier"] == 1
    assert body["counts"]["done"] == 1
    assert body["counts"]["cancelled"] == 1
    assert [entry["ticket_no"] for entry in body["queue"]] == ["W-TEST-1"]
    assert len(body["appointments"]) == 5


def test_status_change_writes_history_and_arrival_stamp(client, db_session):
    """Board moves are audited: PATCH status writes a history row and stamps
    checked_in_at on arrival / started_at when service begins."""
    from app.models.appointment_status_history import AppointmentStatusHistory

    user = make_user(db_session)
    barber = _seed_barber(db_session)
    customer = _seed_customer(db_session, phone="01008009013")
    appt = _seed_appointment(
        db_session, customer, barber, _today(), "15:00", status="confirmed"
    )
    db_session.expire_all()

    resp = client.patch(
        f"/api/v1/appointments/{appt.id}/status",
        json={"status": "waiting"},
        headers=auth_headers(client),
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["checked_in_at"] is not None

    resp = client.patch(
        f"/api/v1/appointments/{appt.id}/status",
        json={"status": "in_progress"},
        headers=auth_headers(client),
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["started_at"] is not None

    db_session.expire_all()
    rows = (
        db_session.query(AppointmentStatusHistory)
        .filter(AppointmentStatusHistory.appointment_id == appt.id)
        .order_by(AppointmentStatusHistory.id)
        .all()
    )
    assert [(r.from_status, r.to_status) for r in rows] == [
        ("confirmed", "waiting"),
        ("waiting", "in_progress"),
    ]
    assert all(r.changed_by_user_id == user.id for r in rows)


def test_generic_patch_status_also_writes_history(client, db_session):
    """The generic PATCH /appointments/{id} path must not bypass the trail."""
    from app.models.appointment_status_history import AppointmentStatusHistory

    make_user(db_session)
    barber = _seed_barber(db_session)
    customer = _seed_customer(db_session, phone="01008009014")
    appt = _seed_appointment(
        db_session, customer, barber, _today(), "16:00", status="confirmed"
    )
    db_session.expire_all()

    resp = client.patch(
        f"/api/v1/appointments/{appt.id}",
        json={"status": "waiting"},
        headers=auth_headers(client),
    )
    assert resp.status_code == 200, resp.text

    db_session.expire_all()
    rows = (
        db_session.query(AppointmentStatusHistory)
        .filter(AppointmentStatusHistory.appointment_id == appt.id)
        .all()
    )
    assert [(r.from_status, r.to_status, r.source) for r in rows] == [
        ("confirmed", "waiting", "appointments_api")
    ]


def test_status_history_endpoint_returns_timeline(client, db_session):
    """The details-drawer timeline reads GET /appointments/{id}/status-history."""
    make_user(db_session)
    barber = _seed_barber(db_session)
    customer = _seed_customer(db_session, phone="01008009015")
    appt = _seed_appointment(
        db_session, customer, barber, _today(), "17:00", status="confirmed"
    )
    db_session.expire_all()

    for target in ("waiting", "in_progress"):
        resp = client.patch(
            f"/api/v1/appointments/{appt.id}/status",
            json={"status": target},
            headers=auth_headers(client),
        )
        assert resp.status_code == 200, resp.text

    resp = client.get(
        f"/api/v1/appointments/{appt.id}/status-history",
        headers=auth_headers(client),
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert [(r["from_status"], r["to_status"]) for r in body] == [
        ("confirmed", "waiting"),
        ("waiting", "in_progress"),
    ]
    assert all(r["source"] == "reception_board" for r in body)
    assert all(r["created_at"] for r in body)

    resp = client.get(
        "/api/v1/appointments/999999/status-history",
        headers=auth_headers(client),
    )
    assert resp.status_code == 404


# --- invoices invalid month ------------------------------------------------


def test_invoices_invalid_month_returns_422(client, db_session):
    make_user(db_session)
    resp = client.get(
        "/api/v1/invoices",
        params={"month": "2026-13"},
        headers=auth_headers(client),
    )
    assert resp.status_code == 422, resp.text


# --- runtime schema gate ---------------------------------------------------


def test_runtime_schema_skips_when_at_alembic_head(monkeypatch):
    import app.db.runtime_schema as runtime_schema

    monkeypatch.setattr(runtime_schema, "_alembic_head_matches", lambda: True)

    def _fail(*args, **kwargs):  # pragma: no cover - must never run
        raise AssertionError("create_all must not run on a migrated database")

    monkeypatch.setattr(runtime_schema.Base.metadata, "create_all", _fail)
    assert runtime_schema.ensure_runtime_schema() is None

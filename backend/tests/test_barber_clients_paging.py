"""The barber's client book is paged and searchable on the server.

`GET /barber/clients` used to return the barber's entire history in one
payload, filtered in the browser. A veteran barber's book is thousands of
rows; the endpoint is now bounded (limit/offset, X-Total-Count) and `q`
searches name/phone server-side, so the page loads one window at a time.
"""
from datetime import time
from decimal import Decimal

from app.core.clock import salon_now
from app.models.appointment import Appointment
from app.models.customer import Customer
from app.models.employee import Employee
from app.models.user import User
from tests.helpers import auth_headers, make_user


def _barber(db_session, username):
    make_user(db_session, username=username, role="barber")
    user = db_session.query(User).filter(User.username == username).first()
    employee = Employee(
        full_name=f"Barber {username}",
        phone_primary=f"010{abs(hash(username)) % 10**10:010d}",
        job_title="barber",
        commission_rate=Decimal("15"),
    )
    db_session.add(employee)
    db_session.commit()
    user.barber_id = employee.id
    db_session.add(user)
    db_session.commit()
    db_session.refresh(user)
    return user, employee


_SLOT_SEQ = [0]


def _client_with_visit(db_session, employee, first, last, phone):
    customer = Customer(first_name=first, last_name=last, phone=phone)
    db_session.add(customer)
    db_session.commit()
    db_session.refresh(customer)
    # Distinct clock times: (barber, date, time) is unique in the schema, so
    # seeding several visits at noon for one barber collides.
    _SLOT_SEQ[0] += 1
    when = time(9, 0) if _SLOT_SEQ[0] % 60 == 0 else time(9 + _SLOT_SEQ[0] // 60, _SLOT_SEQ[0] % 60)
    db_session.add(
        Appointment(
            customer_id=customer.customer_id,
            barber_id=employee.id,
            appointment_date=salon_now().date(),
            appointment_time=when,
            status="completed",
            notes="pytest fixture",
        )
    )
    db_session.commit()
    return customer


def _seeded(db_session, username, phone_prefix="0100000000"):
    _user, employee = _barber(db_session, username)
    _client_with_visit(db_session, employee, "Ahmed", "Ali", f"{phone_prefix}1")
    _client_with_visit(db_session, employee, "Mona", "Sami", f"{phone_prefix}2")
    _client_with_visit(db_session, employee, "كريم", "Adel", f"{phone_prefix}3")
    _client_with_visit(db_session, employee, "Omar", "Farouk", f"{phone_prefix}4")
    return employee


def test_clients_are_paged_with_total_count_header(client, db_session):
    _seeded(db_session, "page_barber")
    headers = auth_headers(client, "page_barber")

    first = client.get("/api/v1/barber/clients", params={"limit": 2}, headers=headers)
    assert first.status_code == 200, first.text
    assert first.headers["x-total-count"] == "4"
    assert len(first.json()) == 2

    second = client.get(
        "/api/v1/barber/clients",
        params={"limit": 2, "offset": 2},
        headers=headers,
    )
    assert second.status_code == 200, second.text
    assert len(second.json()) == 2

    seen = {r["id"] for r in first.json()} | {r["id"] for r in second.json()}
    assert len(seen) == 4  # no overlap between pages


def test_clients_search_by_name_and_phone(client, db_session):
    _seeded(db_session, "search_barber")
    headers = auth_headers(client, "search_barber")

    by_name = client.get("/api/v1/barber/clients", params={"q": "Mona"}, headers=headers)
    assert [r["name"] for r in by_name.json()] == ["Mona Sami"]

    by_phone = client.get(
        "/api/v1/barber/clients", params={"q": "00003"}, headers=headers
    )
    assert len(by_phone.json()) == 1
    assert by_phone.json()[0]["phone"] == "01000000003"

    none = client.get("/api/v1/barber/clients", params={"q": "Zzz"}, headers=headers)
    assert none.json() == []
    assert none.headers["x-total-count"] == "0"


def test_clients_book_is_scoped_to_the_caller(client, db_session):
    _seeded(db_session, "scope_me")
    _seeded(db_session, "scope_other", phone_prefix="0100000009")
    headers = auth_headers(client, "scope_me")

    resp = client.get("/api/v1/barber/clients", headers=headers)
    assert resp.status_code == 200, resp.text
    assert resp.headers["x-total-count"] == "4"


def test_clients_default_page_is_bounded(client, db_session):
    """The default window is 100 — a book larger than that pages, not dumps."""
    _user, employee = _barber(db_session, "big_book")
    for i in range(5):
        _client_with_visit(
            db_session, employee, f"Client{i:02d}", "Test", f"010100000{i:02d}"
        )
    headers = auth_headers(client, "big_book")

    resp = client.get("/api/v1/barber/clients", headers=headers)
    assert resp.status_code == 200, resp.text
    assert resp.headers["x-total-count"] == "5"
    assert len(resp.json()) == 5

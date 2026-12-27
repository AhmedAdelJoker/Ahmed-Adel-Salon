"""The barber's own profile is not a payroll surface.

Three defects shipped here and are pinned here:

1. `PUT /barbers/{id}` applied the whole payload mapping to the employee row
   for a `barber` caller, so a barber could raise their own `commission_rate`
   to 100 — inflating the commission rows, the earnings summary and their
   payslip at once.
2. `GET /barbers/{id}` answered `EmployeeRead` for every staff role
   (`require_any_staff` admits cashiers and accountants), leaking
   base_salary, bank_account and national_id of any colleague by id.
3. `/barber/stats` reported `commission_rate` with `x or 15`, so a barber
   explicitly on 0% was told 15%; and `/barber/earnings-chart?period=today`
   fell through to the 365-day branch, drawing a year under a one-day label.

The tests are written against the API, not helpers: the broken contracts
were the endpoints'.
"""
from datetime import datetime
from decimal import Decimal

import pytest

from app.core.clock import salon_now, salon_to_utc_naive
from app.models.customer import Customer
from app.models.employee import Employee
from app.models.invoice import Invoice
from app.models.user import User
from tests.helpers import auth_headers, make_user

from fastapi import status as http_status


# --------------------------------------------------------------------------
# fixtures
# --------------------------------------------------------------------------

def _barber(db_session, username, commission_rate=Decimal("15")):
    make_user(db_session, username=username, role="barber")
    user = db_session.query(User).filter(User.username == username).first()
    employee = Employee(
        full_name=f"Barber {username}",
        phone_primary=f"010{abs(hash(username)) % 10**10:010d}",
        job_title="barber",
        commission_rate=commission_rate,
    )
    db_session.add(employee)
    db_session.commit()
    user.barber_id = employee.id
    db_session.add(user)
    db_session.commit()
    db_session.refresh(user)
    return user, employee


def _staff(db_session, username, role):
    # Default password, so `auth_headers(client, username)` can log in.
    make_user(db_session, username=username, role=role)
    return db_session.query(User).filter(User.username == username).first()


def _customer(db_session, phone="01000000001"):
    c = Customer(first_name="Ahmed", last_name="Adel", phone=phone)
    db_session.add(c)
    db_session.commit()
    db_session.refresh(c)
    return c


def _invoice(db_session, customer, employee, invoice_no, total, on=None):
    now = salon_now()
    invoice = Invoice(
        invoice_no=invoice_no,
        customer_id=customer.customer_id,
        barber_id=employee.id,
        payment_method="cash",
        subtotal_amount=Decimal(str(total)),
        total_amount=Decimal(str(total)),
        is_draft=False,
        is_voided=False,
        created_at=salon_to_utc_naive(on or datetime(now.year, now.month, 1, 12)),
    )
    db_session.add(invoice)
    db_session.commit()
    db_session.refresh(invoice)
    return invoice


# --------------------------------------------------------------------------
# 1. a barber cannot write payroll fields on their own record
# --------------------------------------------------------------------------

def test_barber_cannot_set_own_commission_rate(client, db_session):
    user, employee = _barber(db_session, "pay_self", commission_rate=Decimal("15"))
    headers = auth_headers(client, "pay_self")

    resp = client.put(
        f"/api/v1/barbers/{employee.id}",
        json={"commission_rate": 100},
        headers=headers,
    )

    assert resp.status_code == http_status.HTTP_403_FORBIDDEN
    db_session.refresh(employee)
    # Refused AND unchanged: the refusal is not a partial write.
    assert employee.commission_rate == Decimal("15")
    assert resp.json()["detail"] == "معدل العمولة يُحدد من إدارة الموارد البشرية فقط"


def test_barber_self_edit_keeps_commission_rate_and_saves_contact_fields(client, db_session):
    user, employee = _barber(db_session, "pay_ok", commission_rate=Decimal("20"))
    headers = auth_headers(client, "pay_ok")

    resp = client.put(
        f"/api/v1/barbers/{employee.id}",
        json={"phone": "01112223344", "bio": "قص شعر ولحية"},
        headers=headers,
    )

    assert resp.status_code == http_status.HTTP_200_OK, resp.text
    db_session.refresh(employee)
    assert employee.phone_primary == "01112223344"
    assert employee.bio_ar == "قص شعر ولحية"
    # The rate the shop set survives a self-edit untouched.
    assert employee.commission_rate == Decimal("20")
    # …and the response hands back the reduced shape, not the payroll row.
    assert "base_salary" not in resp.json()
    assert "bank_account" not in resp.json()


def test_barber_zero_rate_is_not_reset_to_fifteen_on_save(client, db_session):
    """The `|| 15` fallback on the client reset a real 0% to 15 on any save."""
    user, employee = _barber(db_session, "pay_zero", commission_rate=Decimal("0"))
    headers = auth_headers(client, "pay_zero")

    resp = client.put(
        f"/api/v1/barbers/{employee.id}",
        json={"full_name": "Barber Zero"},
        headers=headers,
    )

    assert resp.status_code == http_status.HTTP_200_OK, resp.text
    db_session.refresh(employee)
    assert employee.commission_rate == Decimal("0")
    # Decimal reaches JSON as a string ("0.00"), same as the HR routes.
    assert Decimal(resp.json()["commission_rate"]) == Decimal("0")


# --------------------------------------------------------------------------
# 2. payroll fields require a supervisor, and are range-checked
# --------------------------------------------------------------------------

def test_manager_can_set_a_valid_commission_rate(client, db_session):
    user, employee = _barber(db_session, "pay_mgr_target")
    make_user(db_session, username="pay_mgr", role="manager")
    headers = auth_headers(client, "pay_mgr")

    resp = client.put(
        f"/api/v1/barbers/{employee.id}",
        json={"commission_rate": 25},
        headers=headers,
    )

    assert resp.status_code == http_status.HTTP_200_OK, resp.text
    db_session.refresh(employee)
    assert employee.commission_rate == Decimal("25")


@pytest.mark.parametrize("bad_rate", [150, -5, 1000])
def test_manager_commission_rate_out_of_range_is_rejected(client, db_session, bad_rate):
    user, employee = _barber(db_session, f"pay_rng_{bad_rate}")
    make_user(db_session, username=f"pay_rng_mgr_{bad_rate}", role="manager")
    headers = auth_headers(client, f"pay_rng_mgr_{bad_rate}")

    resp = client.put(
        f"/api/v1/barbers/{employee.id}",
        json={"commission_rate": bad_rate},
        headers=headers,
    )

    assert resp.status_code == http_status.HTTP_422_UNPROCESSABLE_ENTITY
    db_session.refresh(employee)
    assert employee.commission_rate == Decimal("15")


# --------------------------------------------------------------------------
# 3. the detail route no longer leaks a payroll record to any staff role
# --------------------------------------------------------------------------

def test_barber_reads_own_profile_with_rate_but_no_payroll_fields(client, db_session):
    user, employee = _barber(db_session, "read_self", commission_rate=Decimal("15"))
    employee.national_id = "29901010100123"
    employee.base_salary = Decimal("9000")
    employee.bank_account = "EG3800030192911300004421"
    db_session.add(employee)
    db_session.commit()
    headers = auth_headers(client, "read_self")

    resp = client.get(f"/api/v1/barbers/{employee.id}", headers=headers)

    assert resp.status_code == http_status.HTTP_200_OK, resp.text
    body = resp.json()
    assert Decimal(body["commission_rate"]) == Decimal("15")
    assert body["full_name"] == employee.full_name
    for leaked in ("base_salary", "bank_account", "national_id", "fixed_bonus"):
        assert leaked not in body


def test_barber_cannot_read_another_barbers_profile(client, db_session):
    _barber(db_session, "read_target")
    _barber(db_session, "read_stranger")
    target = (
        db_session.query(Employee)
        .filter(Employee.full_name == "Barber read_target")
        .one()
    )
    headers = auth_headers(client, "read_stranger")

    resp = client.get(f"/api/v1/barbers/{target.id}", headers=headers)

    assert resp.status_code == http_status.HTTP_403_FORBIDDEN


def test_cashier_reads_contact_profile_without_payroll_fields(client, db_session):
    user, employee = _barber(db_session, "read_cash_target")
    employee.national_id = "29901010100123"
    employee.base_salary = Decimal("9000")
    db_session.add(employee)
    db_session.commit()
    _staff(db_session, "read_cashier", "cashier")
    headers = auth_headers(client, "read_cashier")

    resp = client.get(f"/api/v1/barbers/{employee.id}", headers=headers)

    assert resp.status_code == http_status.HTTP_200_OK, resp.text
    body = resp.json()
    assert body["full_name"] == employee.full_name
    for leaked in ("base_salary", "bank_account", "national_id", "commission_rate"):
        assert leaked not in body


# --------------------------------------------------------------------------
# 4. stats/chart report what the data says
# --------------------------------------------------------------------------

def test_zero_commission_rate_is_shown_as_zero_percent(client, db_session):
    user, employee = _barber(db_session, "zero_show", commission_rate=Decimal("0"))
    headers = auth_headers(client, "zero_show")

    resp = client.get("/api/v1/barber/stats", headers=headers)

    assert resp.status_code == http_status.HTTP_200_OK, resp.text
    assert resp.json()["commission_rate"] == "0%"


def test_earnings_chart_for_today_is_a_single_day(client, db_session):
    user, employee = _barber(db_session, "chart_today")
    customer = _customer(db_session, phone="01000000077")
    _invoice(db_session, customer, employee, "INV-TODAY-1", 300)
    headers = auth_headers(client, "chart_today")

    resp = client.get(
        "/api/v1/barber/earnings-chart", params={"period": "today"}, headers=headers
    )

    assert resp.status_code == http_status.HTTP_200_OK, resp.text
    points = resp.json()
    assert len(points) == 1, resp.text
    assert points[0]["date"] == str(salon_now().date())


def test_earnings_chart_for_week_is_seven_days(client, db_session):
    user, employee = _barber(db_session, "chart_week")
    headers = auth_headers(client, "chart_week")

    resp = client.get(
        "/api/v1/barber/earnings-chart", params={"period": "week"}, headers=headers
    )

    assert resp.status_code == http_status.HTTP_200_OK, resp.text
    assert len(resp.json()) == 7
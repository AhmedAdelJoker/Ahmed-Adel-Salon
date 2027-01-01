"""Phase 0 dashboard contracts: numbers the five role dashboards render.

Each test pins a defect found in the pre-execution audit:

- `/dashboard/manager-summary` returned all-time camelCase totals while the
  manager page read today-scoped snake_case fields, so every KPI rendered its
  zero fallback (efficiency a hard-coded "95%").
- Voided invoices (`is_voided`, the void flag) counted as revenue on the
  owner/cashier summaries while the financial reports excluded them.
- `/owner/dashboard-stats` carried no collections figure, so the accountant
  page typed "88%" into the JSX.
- `/barber/stats` carried no presence fact, so the barber badge was a constant.
"""

from datetime import datetime, time
from decimal import Decimal

from app.core.clock import salon_now, utc_now_naive
from app.models.appointment import Appointment
from app.models.customer import Customer
from app.models.discount_approval_request import DiscountApprovalRequest
from app.models.employee import Employee
from app.models.employee_presence_log import EmployeePresenceLog
from app.models.invoice import Invoice
from app.models.invoice_adjustment_request import InvoiceAdjustmentRequest
from app.models.invoice_payment import InvoicePayment
from app.models.user import User
from tests.helpers import auth_headers, make_user


def _headers(client, db_session, username, role):
    make_user(db_session, username=username, role=role)
    return auth_headers(client, username=username)


def _customer(db_session, phone):
    customer = Customer(first_name="Phase", last_name="Zero", phone=phone)
    db_session.add(customer)
    db_session.flush()
    return customer


def _invoice(db_session, customer, number, total, *, is_voided=False, created_at=None):
    row = Invoice(
        invoice_no=number,
        customer_id=customer.customer_id,
        payment_method="cash",
        subtotal_amount=Decimal(str(total)),
        total_amount=Decimal(str(total)),
        is_draft=False,
        is_voided=is_voided,
        created_at=created_at or utc_now_naive(),
    )
    db_session.add(row)
    db_session.flush()
    return row


def _employee(db_session, name, phone, job_title="barber"):
    employee = Employee(
        full_name=name,
        phone_primary=phone,
        job_title=job_title,
        commission_rate=Decimal("15"),
    )
    db_session.add(employee)
    db_session.flush()
    return employee


def test_manager_summary_contract(client, db_session, monkeypatch):
    # Freeze "now" at 15:00 salon time so both seeded appointments (09:00
    # completed, 10:00 waiting) are due regardless of when the suite runs —
    # before 10:00 the efficiency contract legitimately reports null.
    today = salon_now().date()
    monkeypatch.setattr(
        "app.api.v1.endpoints.dashboard.salon_now",
        lambda: datetime.combine(today, time(15, 0)),
    )
    headers = _headers(client, db_session, "mgr_phase0", "manager")
    manager = db_session.query(User).filter(User.username == "mgr_phase0").first()
    barber = _employee(db_session, "Barber One", "01090000001")
    _employee(db_session, "Cashier One", "01090000002", job_title="cashier")
    customer = _customer(db_session, "01090000003")
    today = salon_now().date()

    # One completed due appointment + one still waiting past its time: the
    # efficiency contract is completed / due = 1/2, a measured 50%.
    for status, hour in (("completed", 9), ("waiting", 10)):
        db_session.add(
            Appointment(
                customer_id=customer.customer_id,
                barber_id=barber.id,
                appointment_date=today,
                appointment_time=time(hour, 0),
                status=status,
                total_estimated_price=Decimal("100"),
                total_estimated_duration_minutes=30,
            )
        )
    invoice = _invoice(db_session, customer, "PH0-MGR-1", 100)
    db_session.add(
        DiscountApprovalRequest(
            invoice_id=invoice.id,
            requested_by_user_id=manager.id,
            requested_discount_amount=Decimal("10"),
            status="pending",
        )
    )
    db_session.add(
        InvoiceAdjustmentRequest(
            invoice_id=invoice.id,
            requested_by_user_id=manager.id,
            request_type="discount",
            reason="phase0 fixture",
            status="pending",
        )
    )
    db_session.commit()

    resp = client.get("/api/v1/dashboard/manager-summary", headers=headers)
    assert resp.status_code == 200, resp.text
    body = resp.json()

    assert body["active_barbers"] == 1  # the cashier is not a service provider
    assert body["today_appointments"] == 2
    assert body["completed_today"] == 1
    assert body["operational_efficiency"] == 50.0
    assert body["pending_discounts"] == 1
    assert body["pending_approvals"] == 2
    # Legacy all-time keys survive for other consumers.
    assert body["appointmentsCount"] == 2


def test_manager_summary_respects_revoked_page(client, db_session):
    """A per-user /manager revocation must be enforced by the API, not only
    by the React route guard."""
    headers = _headers(client, db_session, "mgr_revoked", "manager")
    manager = db_session.query(User).filter(User.username == "mgr_revoked").first()
    manager.permissions = {"/manager": False}
    db_session.add(manager)
    db_session.commit()

    resp = client.get("/api/v1/dashboard/manager-summary", headers=headers)

    assert resp.status_code == 403, resp.text


def test_voided_invoice_is_not_revenue(client, db_session):
    headers = _headers(client, db_session, "own_phase0", "owner")
    customer = _customer(db_session, "01090000011")
    _invoice(db_session, customer, "PH0-VOID", 500, is_voided=True)
    _invoice(db_session, customer, "PH0-OPEN", 100)
    db_session.commit()

    stats = client.get("/api/v1/owner/dashboard-stats", headers=headers).json()["stats"]
    assert stats["todayRevenue"] == 100

    daily = client.get("/api/v1/owner/operating-summary", headers=headers).json()["daily"]
    today_row = next(r for r in daily if r["is_today"])
    assert today_row["revenue"] == 100


def test_accountant_collections_fields(client, db_session):
    headers = _headers(client, db_session, "acc_phase0", "accountant")
    customer = _customer(db_session, "01090000021")
    invoice = _invoice(db_session, customer, "PH0-COLL", 200)
    db_session.add(
        InvoicePayment(invoice_id=invoice.id, payment_method="cash", amount=Decimal("50"))
    )
    db_session.commit()

    stats = client.get("/api/v1/owner/dashboard-stats", headers=headers).json()["stats"]
    assert stats["unconfirmedRevenue"] == 150
    assert stats["collectionEfficiency"] == 25.0
    # No last-month slice in this fixture: null, which the page renders "—".
    assert stats["monthlyGrowth"] is None


def test_barber_stats_reports_presence(client, db_session):
    make_user(db_session, username="bar_phase0", role="barber")
    user = db_session.query(User).filter(User.username == "bar_phase0").first()
    employee = _employee(db_session, "Present Barber", "01090000031")
    user.barber_id = employee.id
    db_session.add(user)
    db_session.commit()
    headers = auth_headers(client, username="bar_phase0")

    before = client.get("/api/v1/barber/stats", headers=headers).json()
    assert before["is_checked_in"] is False
    assert before["presence_status"] is None

    db_session.add(
        EmployeePresenceLog(
            employee_id=employee.id,
            status="in",
            created_at=utc_now_naive(),
        )
    )
    db_session.commit()

    after = client.get("/api/v1/barber/stats", headers=headers).json()
    assert after["is_checked_in"] is True
    assert after["presence_status"] == "in"
    assert after["last_presence_at"] is not None

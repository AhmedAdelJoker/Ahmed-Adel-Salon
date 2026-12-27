"""Separation of duties on approval decisions.

Approved matrix: Owner/Admin decide money (payroll, expenses), Manager runs
operations (discounts, invoice adjustments), the accountant is read/audit only.
"""

from decimal import Decimal

from app.models.customer import Customer
from app.models.discount_approval_request import DiscountApprovalRequest
from app.models.employee import Employee
from app.models.invoice import Invoice
from app.models.payroll_record import PayrollRecord
from tests.helpers import auth_headers, make_user


def _invoice(db_session) -> Invoice:
    customer = Customer(first_name="SoD", last_name="Test", phone="01005557777")
    db_session.add(customer)
    db_session.flush()
    invoice = Invoice(
        invoice_no="INV-SOD-1",
        customer_id=customer.customer_id,
        subtotal_amount=Decimal("200"),
        total_amount=Decimal("200"),
    )
    db_session.add(invoice)
    db_session.commit()
    db_session.refresh(invoice)
    return invoice


def _discount_request(db_session, invoice: Invoice, requester_id: int):
    row = DiscountApprovalRequest(
        invoice_id=invoice.id,
        requested_by_user_id=requester_id,
        requested_discount_amount=Decimal("10"),
        status="pending",
    )
    db_session.add(row)
    db_session.commit()
    db_session.refresh(row)
    return row


def _payroll_record(db_session, employee_id: int, month: int) -> PayrollRecord:
    row = PayrollRecord(
        employee_id=employee_id,
        employee_name_snapshot="SoD Employee",
        period_month=month,
        period_year=2026,
        base_salary=Decimal("1000"),
        net_salary=Decimal("1000"),
        status="calculated",
    )
    db_session.add(row)
    db_session.commit()
    db_session.refresh(row)
    return row


def test_discount_approval_is_management_not_accounting(client, db_session):
    cashier = make_user(db_session, username="sod_cashier", role="cashier")
    make_user(db_session, username="sod_manager", role="manager")
    make_user(db_session, username="sod_accountant", role="accountant")
    invoice = _invoice(db_session)
    request_row = _discount_request(db_session, invoice, cashier.id)

    denied = client.post(
        f"/api/v1/discount-approvals/{request_row.id}/approve",
        json={"decision_note": "ok"},
        headers=auth_headers(client, username="sod_accountant"),
    )
    assert denied.status_code == 403, denied.text

    # The refused attempt did not consume the request.
    allowed = client.post(
        f"/api/v1/discount-approvals/{request_row.id}/approve",
        json={"decision_note": "ok"},
        headers=auth_headers(client, username="sod_manager"),
    )
    assert allowed.status_code == 200, allowed.text


def test_payroll_decisions_are_owners_only(client, db_session):
    make_user(db_session, username="sod_manager2", role="manager")
    make_user(db_session, username="sod_accountant2", role="accountant")
    make_user(db_session, username="sod_owner", role="owner")
    barber = Employee(
        full_name="SoD Barber", phone_primary="01005558888", job_title="barber"
    )
    db_session.add(barber)
    db_session.commit()
    db_session.refresh(barber)

    for username, month in (("sod_manager2", 10), ("sod_accountant2", 9)):
        record = _payroll_record(db_session, barber.id, month)
        resp = client.post(
            f"/api/v1/payroll/{record.id}/audit",
            headers=auth_headers(client, username=username),
        )
        assert resp.status_code == 403, (username, resp.text)

    cancelled = _payroll_record(db_session, barber.id, 8)
    denied_cancel = client.post(
        f"/api/v1/payroll/{cancelled.id}/cancel",
        headers=auth_headers(client, username="sod_accountant2"),
    )
    assert denied_cancel.status_code == 403, denied_cancel.text

    allowed = _payroll_record(db_session, barber.id, 7)
    ok = client.post(
        f"/api/v1/payroll/{allowed.id}/audit",
        headers=auth_headers(client, username="sod_owner"),
    )
    assert ok.status_code == 200, ok.text


def test_auditing_a_payroll_twice_is_refused_and_logged_once(client, db_session):
    """APPR-09: only `calculated` can be audited, so the second click is 409."""
    from app.models.approval_event import ApprovalEvent

    make_user(db_session, username="sod_owner3", role="owner")
    barber = Employee(
        full_name="SoD Barber 3", phone_primary="01005559999", job_title="barber"
    )
    db_session.add(barber)
    db_session.commit()
    db_session.refresh(barber)
    record = _payroll_record(db_session, barber.id, 6)
    headers = auth_headers(client, username="sod_owner3")

    first = client.post(f"/api/v1/payroll/{record.id}/audit", headers=headers)
    assert first.status_code == 200, first.text
    assert first.json()["status"] == "audited"

    second = client.post(f"/api/v1/payroll/{record.id}/audit", headers=headers)
    assert second.status_code == 409, second.text

    db_session.rollback()
    assert (
        db_session.query(ApprovalEvent)
        .filter(ApprovalEvent.kind == "payroll", ApprovalEvent.source_id == record.id)
        .count()
        == 1
    )

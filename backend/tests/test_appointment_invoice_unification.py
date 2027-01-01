"""S2: POST /appointments/{id}/issue-invoice runs the manual-sale money rules.

The endpoint used to be a second, divergent checkout (untaxed snapshot
totals, no shift stamp, stock skipped for session appointments, no status
history). These tests pin the unified behaviour: VAT + service charge via
PosCheckoutService.calculate_totals, shift stamped on invoice AND payment,
structured APPOINTMENT_ALREADY_INVOICED on re-issue, and the appointment
landing on `done` with an invoice_payment history row.
"""
from decimal import Decimal

from app.models.appointment import Appointment
from app.models.appointment_status_history import AppointmentStatusHistory
from app.models.business_settings import BusinessSettings
from app.models.invoice import Invoice
from app.models.invoice_payment import InvoicePayment
from app.models.pos_shift import PosShift
from tests.test_appointments import _payload, _setup


def _issued_appointment(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    created = client.post(
        "/api/v1/appointments",
        json=_payload(customer.customer_id, barber.id, service.id),
        headers=headers,
    )
    assert created.status_code == 201, created.text
    return headers, customer, barber, service, created.json()["id"]


def test_second_issue_is_structured_409_naming_existing_invoice(client, db_session):
    headers, _, _, _, appointment_id = _issued_appointment(client, db_session)
    first = client.post(
        f"/api/v1/appointments/{appointment_id}/issue-invoice",
        params={"payment_method": "cash"},
        headers=headers,
    )
    assert first.status_code == 201, first.text

    second = client.post(
        f"/api/v1/appointments/{appointment_id}/issue-invoice",
        params={"payment_method": "cash"},
        headers=headers,
    )
    assert second.status_code == 409, second.text
    detail = second.json()["detail"]
    assert detail["code"] == "APPOINTMENT_ALREADY_INVOICED"
    assert detail["invoice_id"] == first.json()["invoice_id"]
    assert detail["invoice_no"] == first.json()["invoice_no"]
    assert db_session.query(Invoice).count() == 1


def test_tax_and_service_charge_apply_like_manual_sale(client, db_session, monkeypatch):
    headers, _, _, _, appointment_id = _issued_appointment(client, db_session)
    db_session.add(BusinessSettings(salon_name="Salon Pro", tax_rate=Decimal("14")))
    db_session.commit()

    from app.services.financial_policy import get_financial_policy as real_policy

    monkeypatch.setattr(
        "app.api.v1.endpoints.appointments_invoicing.get_financial_policy",
        lambda db: {**real_policy(db), "serviceChargeRate": 5},
    )

    issued = client.post(
        f"/api/v1/appointments/{appointment_id}/issue-invoice",
        params={"payment_method": "cash"},
        headers=headers,
    )
    assert issued.status_code == 201, issued.text

    invoice = db_session.query(Invoice).filter(Invoice.id == issued.json()["invoice_id"]).first()
    assert float(invoice.subtotal_amount) == 100
    assert float(invoice.service_charge_amount) == 5
    assert float(invoice.tax_rate) == 14
    assert float(invoice.tax_amount) > 0
    # Internally consistent with the manual path's arithmetic.
    assert float(invoice.total_amount) == (
        float(invoice.subtotal_amount)
        - float(invoice.discount_amount)
        + float(invoice.tax_amount)
        + float(invoice.service_charge_amount)
    )

    payment = (
        db_session.query(InvoicePayment)
        .filter(InvoicePayment.invoice_id == invoice.id)
        .first()
    )
    assert payment is not None
    assert float(payment.amount) == float(invoice.total_amount)


def test_shift_is_stamped_on_invoice_and_payment(client, db_session):
    headers, customer, barber, service, appointment_id = _issued_appointment(client, db_session)
    # _setup already created the cashier user; find it by the login name.
    from app.models.user import User

    cashier = db_session.query(User).filter(User.username == "cashier1").first()
    assert cashier is not None
    shift = PosShift(user_id=cashier.id, status="open")
    db_session.add(shift)
    db_session.commit()
    db_session.refresh(shift)

    issued = client.post(
        f"/api/v1/appointments/{appointment_id}/issue-invoice",
        params={"payment_method": "card"},
        headers=headers,
    )
    assert issued.status_code == 201, issued.text

    invoice = db_session.query(Invoice).filter(Invoice.id == issued.json()["invoice_id"]).first()
    assert invoice.shift_id == shift.id
    payment = (
        db_session.query(InvoicePayment)
        .filter(InvoicePayment.invoice_id == invoice.id)
        .first()
    )
    assert payment is not None
    assert payment.shift_id == shift.id
    assert payment.payment_method == "card"


def test_appointment_done_with_invoice_payment_history(client, db_session):
    headers, _, _, _, appointment_id = _issued_appointment(client, db_session)
    issued = client.post(
        f"/api/v1/appointments/{appointment_id}/issue-invoice",
        params={"payment_method": "cash"},
        headers=headers,
    )
    assert issued.status_code == 201, issued.text

    db_session.rollback()
    appointment = db_session.query(Appointment).filter(Appointment.id == appointment_id).first()
    assert appointment.status == "done"

    history = (
        db_session.query(AppointmentStatusHistory)
        .filter(
            AppointmentStatusHistory.appointment_id == appointment_id,
            AppointmentStatusHistory.source == "invoice_payment",
        )
        .all()
    )
    assert len(history) == 1
    assert history[0].to_status == "done"

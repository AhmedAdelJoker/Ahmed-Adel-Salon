"""The daily schedule PDF export is a real document, not a JSON stub.

The export lived inside the 2000-line appointments router with no test at all
(any serializer-field mix-up 500'd on the first row). It now has its own
router; this pins the contract: a real PDF with the right media type.
"""
from datetime import timedelta

from app.core.clock import salon_now
from tests.test_appointments import _payload, _setup


def test_schedule_pdf_export_returns_a_pdf(client, db_session):
    headers, customer, barber, service = _setup(client, db_session)
    day = (salon_now().date() + timedelta(days=1)).isoformat()
    payload = _payload(customer.customer_id, barber.id, service.id)
    payload["appointment_date"] = day
    created = client.post("/api/v1/appointments", json=payload, headers=headers)
    assert created.status_code == 201, created.text

    resp = client.get(
        "/api/v1/appointments/export/pdf",
        params={"date": day},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert resp.headers["content-type"].startswith("application/pdf")
    assert resp.content.startswith(b"%PDF")

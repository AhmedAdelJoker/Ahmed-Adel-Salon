"""Hardening regressions for the `/owner` cockpit (2026-12-07 review).

Each test pins one defect the review found by reading the code against the
live database:

  - an invoice raised in the first hours of the salon day (still the
    previous UTC date) was filed under the UTC date, not the salon day;
  - shift age was computed by subtracting a UTC-stored stamp from salon
    wall-clock "now", inflating it by the full UTC offset;
  - the cancellation rate divided by every future booking as well as the
    bookings that had already happened;
  - a trend against a zero baseline reported a confident +100%;
  - alert destinations named routes that were never declared, so the
    click silently bounced to the role home page;
  - an unknown `period` was silently answered as "today".
"""

from datetime import date as date_cls
from datetime import datetime, time, timedelta
from decimal import Decimal

from app.core.clock import salon_day_bounds_utc, salon_now, utc_now_naive
from app.models.appointment import Appointment
from app.models.customer import Customer
from app.models.employee import Employee
from app.models.employee_document import EmployeeDocument
from app.models.invoice import Invoice
from app.models.notification import Notification
from app.models.pos_shift import PosShift
from app.models.user import User
from tests.helpers import auth_headers, make_user

SUMMARY = "/api/v1/owner/operating-summary"
STATS = "/api/v1/owner/dashboard-stats"
ALERTS = "/api/v1/owner/alerts"


def _owner(client, db_session, username="cockpit_owner"):
    make_user(db_session, username=username, role="owner")
    return auth_headers(client, username=username)


def _invoice(db_session, *, number, total, created_at):
    phone_code = sum(ord(ch) for ch in number) % 100000
    customer = Customer(first_name="C", last_name=number, phone=f"011{phone_code:08d}")
    db_session.add(customer)
    db_session.flush()
    row = Invoice(
        invoice_no=number,
        customer_id=customer.customer_id,
        payment_method="cash",
        subtotal_amount=total,
        discount_amount=0,
        total_amount=total,
        is_draft=False,
        created_at=created_at,
    )
    db_session.add(row)
    db_session.flush()
    return row


def _today() -> date_cls:
    return salon_now().date()


def test_invoice_in_the_first_salon_hours_is_filed_on_the_salon_day(client, db_session):
    headers = _owner(client, db_session)
    today = _today()

    # 01:00 Cairo today == 22:00 UTC yesterday (UTC+3) / 23:00 UTC the day
    # before in winter (UTC+2) -- either way the UTC date is still
    # yesterday while the salon day is already today.
    start_utc, _ = salon_day_bounds_utc(today)
    created_utc = start_utc + timedelta(hours=1)
    assert created_utc.date() != today  # the case this test exists for

    _invoice(db_session, number="H-EARLY", total=Decimal("300"), created_at=created_utc)
    db_session.commit()

    daily = client.get(SUMMARY, headers=headers).json()["daily"]
    today_row = next(r for r in daily if r["is_today"])
    yesterday_row = next(
        r for r in daily if r["date"] == (today - timedelta(days=1)).isoformat()
    )

    assert today_row["revenue"] == 300.0
    assert yesterday_row["revenue"] == 0.0


def test_open_shift_age_uses_the_stored_utc_stamp(client, db_session):
    headers = _owner(client, db_session)
    user = db_session.query(User).filter(User.username == "cockpit_owner").first()

    db_session.add(
        PosShift(
            user_id=user.id,
            status="open",
            opened_at=utc_now_naive() - timedelta(hours=2),
            opening_cash=Decimal("100"),
        )
    )
    db_session.commit()

    shift = client.get(SUMMARY, headers=headers).json()["day_status"]["open_shift"]

    # ~2 hours, not ~5: the old subtraction read the UTC stamp as salon
    # wall-clock and added the whole Cairo offset to the age.
    assert 1.5 <= shift["hours_open"] <= 2.5
    assert shift["overdue"] is False


def test_cancellation_rate_ignores_future_bookings(client, db_session):
    headers = _owner(client, db_session)
    today = _today()

    barber = Employee(full_name="Clipper", phone_primary="0107770001")
    customer = Customer(first_name="Walk", last_name="In", phone="0107770002")
    db_session.add_all([barber, customer])
    db_session.flush()

    def appt(day, status, hour):
        db_session.add(
            Appointment(
                customer_id=customer.customer_id,
                barber_id=barber.id,
                appointment_date=day,
                appointment_time=time(hour=hour),
                status=status,
            )
        )

    appt(today, "confirmed", 10)
    appt(today, "cancelled", 11)
    # Future bookings inside the requested window: they have not happened,
    # so they belong neither in the numerator nor the denominator.
    appt(today + timedelta(days=3), "confirmed", 10)
    appt(today + timedelta(days=4), "confirmed", 10)
    appt(today + timedelta(days=5), "cancelled", 10)
    db_session.commit()

    stats = client.get(SUMMARY, headers=headers).json()["cancellations"]

    assert stats["total"] == 2
    assert stats["count"] == 1
    assert stats["rate"] == 50.0


def test_trend_without_a_baseline_is_null_not_plus_100(client, db_session):
    headers = _owner(client, db_session)
    today = _today()

    created_utc = salon_day_bounds_utc(today)[0] + timedelta(hours=12)
    _invoice(db_session, number="H-TREND", total=Decimal("500"), created_at=created_utc)
    db_session.commit()

    stats = client.get(STATS, params={"period": "today"}, headers=headers).json()["stats"]

    assert stats["todayRevenue"] == 500.0
    # Yesterday measured no revenue, so there is no growth rate to report.
    # The old `_trend` answered 100 here.
    assert stats["todayRevenueTrend"] is None
    assert stats["avgInvoiceTrend"] is None


def test_unknown_period_is_rejected_instead_of_answered_as_today(client, db_session):
    headers = _owner(client, db_session)

    resp = client.get(STATS, params={"period": "fortnight"}, headers=headers)

    assert resp.status_code == 422


def test_alert_destinations_are_real_routes(client, db_session):
    headers = _owner(client, db_session)
    user = db_session.query(User).filter(User.username == "cockpit_owner").first()

    employee = Employee(full_name="Documented", phone_primary="0107771001")
    db_session.add(employee)
    db_session.flush()
    db_session.add(
        EmployeeDocument(
            employee_id=employee.id,
            title="Health certificate",
            file_url="/uploads/doc.pdf",
            expiry_date=datetime.combine(_today() - timedelta(days=1), datetime.min.time()),
        )
    )
    db_session.add(
        Notification(user_id=user.id, title="Shift note", message="Drawer counted")
    )
    db_session.add(
        PosShift(
            user_id=user.id,
            status="open",
            opened_at=utc_now_naive() - timedelta(hours=30),
            opening_cash=Decimal("50"),
        )
    )
    db_session.commit()

    body = client.get(ALERTS, headers=headers).json()
    by_source = {a["source"]: a for a in body["alerts"]}

    # "/owner/hr" and "/notifications" were never declared routes; both
    # silently bounced to the role home page through the `*` fallback.
    assert by_source["employee_documents"]["destination"] == "/manager/hr"
    assert by_source["notifications"]["destination"] == "/owner/alerts"
    assert by_source["pos_shifts"]["destination"] == "/owner/cashbox"


def test_revoked_owner_page_is_forbidden_on_both_cockpit_endpoints(client, db_session):
    """OWNER-05: a per-user `/owner` revocation is enforced by the API too.

    The React router already hides the page, but the financial figures behind
    it stayed readable with a valid token. Both cockpit endpoints must answer
    403 once the page is revoked for that user.
    """
    headers = _owner(client, db_session, username="cockpit_revoked")
    user = db_session.query(User).filter(User.username == "cockpit_revoked").first()
    user.permissions = {"/owner": False}
    db_session.add(user)
    db_session.commit()

    assert client.get(STATS, headers=headers).status_code == 403
    assert client.get(SUMMARY, headers=headers).status_code == 403


def test_explicit_owner_permission_true_still_reads(client, db_session):
    """An explicit `True` never grants beyond the role gate, but it must not
    break a legitimate owner either."""
    headers = _owner(client, db_session, username="cockpit_allowed")
    user = db_session.query(User).filter(User.username == "cockpit_allowed").first()
    user.permissions = {"/owner": True}
    db_session.add(user)
    db_session.commit()

    assert client.get(STATS, headers=headers).status_code == 200
    assert client.get(SUMMARY, headers=headers).status_code == 200

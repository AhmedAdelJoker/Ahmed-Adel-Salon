"""OWNER-06 / OWNER-07 regressions on `/owner/dashboard-stats`.

- OWNER-06: the weekly series must carry the ISO day beside the legacy Arabic
  `name`, so the frontend can localize weekday labels; the unnamed-service
  fallback must be a stable code, not Arabic display text.
- OWNER-07: a failed new-customers count is `None` (the UI renders "—"),
  never a fabricated 0.
"""

from datetime import timedelta
from decimal import Decimal

from app.core.clock import salon_day_bounds_utc, salon_now
from app.models.customer import Customer
from app.models.invoice import Invoice
from app.models.invoice_item import InvoiceItem
from app.services import owner_dashboard
from tests.helpers import auth_headers, make_user

STATS = "/api/v1/owner/dashboard-stats"


def _owner(client, db_session, username="owner_stats"):
    make_user(db_session, username=username, role="owner")
    return auth_headers(client, username=username)


def _invoice_with_item(db_session, *, number, service_name, total):
    """One revenue invoice dated today with a single line."""
    phone_code = sum(ord(ch) for ch in number) % 100000
    customer = Customer(first_name="C", last_name=number, phone=f"010{phone_code:08d}")
    db_session.add(customer)
    db_session.flush()
    created_at = salon_day_bounds_utc(salon_now().date())[0] + timedelta(hours=12)
    invoice = Invoice(
        invoice_no=number,
        customer_id=customer.customer_id,
        payment_method="cash",
        subtotal_amount=total,
        discount_amount=0,
        total_amount=total,
        is_draft=False,
        created_at=created_at,
    )
    db_session.add(invoice)
    db_session.flush()
    db_session.add(
        InvoiceItem(
            invoice_id=invoice.id,
            service_name=service_name,
            quantity=1,
            unit_price=total,
            total_price=total,
        )
    )
    db_session.commit()
    return invoice


def test_weekly_rows_carry_the_iso_day_beside_the_legacy_name(client, db_session):
    """OWNER-06: the UI localizes from `date`; `name` stays for old clients."""
    headers = _owner(client, db_session)
    today = salon_now().date()

    rows = client.get(STATS, headers=headers).json()["weekly_data"]

    expected = [
        (today - timedelta(days=offset)).isoformat() for offset in range(6, -1, -1)
    ]
    assert [row["date"] for row in rows] == expected
    assert all(row["name"] for row in rows)


def test_unnamed_service_slice_uses_a_code_not_arabic_text(client, db_session):
    """OWNER-06: the fallback is a code the client can localize."""
    headers = _owner(client, db_session)
    _invoice_with_item(
        db_session, number="OWNER06-1", service_name="", total=Decimal("100")
    )

    slices = client.get(
        STATS, params={"period": "today"}, headers=headers
    ).json()["service_distribution"]

    assert slices == [{"name": "unknown", "value": 100}]
    assert all(s["name"] != "خدمة" for s in slices)


class _UnqueryableCustomer:
    """Customer stand-in whose count query raises inside the service."""

    customer_id = 0
    created_at = None


def test_failed_new_customers_count_is_null_not_zero(
    client, db_session, monkeypatch
):
    """OWNER-07: unknown is None, not a measured-looking 0."""
    headers = _owner(client, db_session)
    monkeypatch.setattr(owner_dashboard, "Customer", _UnqueryableCustomer)

    stats = client.get(STATS, headers=headers).json()["stats"]

    assert stats["newCustomersThisWeek"] is None


def test_new_customers_count_is_measured_when_the_query_works(client, db_session):
    """The happy path stays an integer so the UI prints a real number."""
    headers = _owner(client, db_session)
    db_session.add(Customer(first_name="New", last_name="One", phone="01099990001"))
    db_session.commit()

    stats = client.get(STATS, headers=headers).json()["stats"]

    assert stats["newCustomersThisWeek"] == 1


def test_etag_is_revalidated_with_if_none_match(client, db_session):
    """OWNER-20: the ETag is read, not only attached."""
    headers = _owner(client, db_session, username="owner_etag")

    first = client.get(STATS, headers=headers)
    assert first.status_code == 200
    etag = first.headers["ETag"]

    not_modified = client.get(STATS, headers={**headers, "If-None-Match": etag})
    assert not_modified.status_code == 304
    assert not_modified.headers["ETag"] == etag
    assert not_modified.content == b""

    # A different tag is a client asking for a body it does not have.
    changed = client.get(STATS, headers={**headers, "If-None-Match": 'W/"nope"'})
    assert changed.status_code == 200


def test_cockpit_reads_are_rate_limited(client, db_session, monkeypatch):
    """OWNER-31: a scripted hot loop gets a 429 with Retry-After, not a read."""
    headers = _owner(client, db_session, username="owner_rate")
    from app.core import limiter

    monkeypatch.setattr(limiter, "hit", lambda *args, **kwargs: 7)

    resp = client.get(STATS, headers=headers)

    assert resp.status_code == 429
    assert resp.headers.get("Retry-After") == "7"

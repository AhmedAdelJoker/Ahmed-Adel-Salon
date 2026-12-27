"""POS-05 / POS-06 fixes.

POS-05: every phone-less guest was booked onto one shared Walk-in customer
row, so visits/points (and the tier discount they unlock) accumulated across
unrelated visitors. The anonymous row must never earn, redeem or price
loyalty.

POS-06: a service line (or a service offer) without a performer was accepted
by the server, booking zero commission and an unattributed service log.
"""

from decimal import Decimal

from app.models.business_settings import BusinessSettings
from app.models.customer import Customer
from app.models.offer import Offer
from app.models.offer_product import OfferProduct
from app.models.offer_service import OfferService
from app.models.product import Product
from tests.helpers import auth_headers, make_user
from tests.test_dashboard import _seed_customer
from tests.test_invoice_create import _item, _seed_barber, _seed_service


def _enable_loyalty(db_session):
    db_session.add(
        BusinessSettings(
            salon_name="Test",
            loyalty_settings={
                "enabled": True,
                "points_per_egp": 0.1,
                "redemption_rate": 0.5,
                # min_visits 0 means every customer row -- including the
                # shared Walk-in one -- would price a 10% discount.
                "tiers": [
                    {"name": "Gold", "min_visits": 0, "discount_percent": 10}
                ],
            },
        )
    )
    db_session.commit()


def _seed_shared_walk_in(db_session):
    walk_in = Customer(
        first_name="Walk-in",
        last_name="Customer",
        phone="0000000000",
        visits_count=10,
        loyalty_points=Decimal("50"),
        lifetime_spend=Decimal("500"),
    )
    db_session.add(walk_in)
    db_session.commit()
    db_session.refresh(walk_in)
    return walk_in


def _anonymous_sale(client, service_id, barber_id):
    return client.post(
        "/api/v1/invoices/manual",
        json={
            "customer_name": "أحمد محمد علي",
            "payment_method": "cash",
            "items": [_item(service_id, barber_id, qty=1, price=100)],
        },
        headers=auth_headers(client),
    )


# --- POS-05: the anonymous Walk-in row never accrues or prices loyalty -----


def test_anonymous_sales_do_not_accrue_or_apply_loyalty(client, db_session):
    make_user(db_session)
    walk_in = _seed_shared_walk_in(db_session)
    _enable_loyalty(db_session)
    service = _seed_service(db_session)
    barber = _seed_barber(db_session)

    for _ in range(2):
        resp = _anonymous_sale(client, service.id, barber.id)
        assert resp.status_code == 200, resp.text
        body = resp.json()
        assert body["customer_id"] == walk_in.customer_id
        # No tier discount from the shared row's accumulated visits.
        assert float(body["discount_amount"]) == 0
        assert float(body["total_amount"]) == 100

    db_session.refresh(walk_in)
    assert walk_in.visits_count == 10
    assert Decimal(str(walk_in.loyalty_points)) == Decimal("50")
    assert Decimal(str(walk_in.lifetime_spend)) == Decimal("500")


def test_walk_in_points_cannot_be_redeemed(client, db_session):
    make_user(db_session)
    walk_in = _seed_shared_walk_in(db_session)
    _enable_loyalty(db_session)
    service = _seed_service(db_session)
    barber = _seed_barber(db_session)

    resp = client.post(
        "/api/v1/invoices/manual",
        json={
            "customer_name": "أحمد محمد علي",
            "payment_method": "cash",
            "points_redeemed": "10",
            "items": [_item(service.id, barber.id, qty=1, price=100)],
        },
        headers=auth_headers(client),
    )
    assert resp.status_code == 400, resp.text

    db_session.refresh(walk_in)
    assert Decimal(str(walk_in.loyalty_points)) == Decimal("50")


def test_real_customer_still_earns_loyalty(client, db_session):
    """The Walk-in guard must not turn loyalty off for real customers."""
    make_user(db_session)
    customer = _seed_customer(db_session, phone="01011119999")
    _enable_loyalty(db_session)
    service = _seed_service(db_session)
    barber = _seed_barber(db_session)

    resp = client.post(
        "/api/v1/invoices/manual",
        json={
            "customer_id": customer.customer_id,
            "payment_method": "cash",
            "items": [_item(service.id, barber.id, qty=1, price=100)],
        },
        headers=auth_headers(client),
    )
    assert resp.status_code == 200, resp.text

    db_session.refresh(customer)
    assert customer.visits_count == 1
    # 10% tier discount is applied, and points accrue on the amount paid.
    assert Decimal(str(customer.loyalty_points)) == Decimal("9")


# --- POS-06: service lines require a performer -----------------------------


def _service_line(service_id, employee_id=None):
    line = {
        "item_type": "service",
        "service_id": service_id,
        "quantity": 1,
        "unit_price": "100",
    }
    if employee_id is not None:
        line["employee_id"] = employee_id
    return line


def test_service_line_without_employee_is_rejected_on_create(client, db_session):
    make_user(db_session)
    customer = _seed_customer(db_session, phone="01002223333")
    service = _seed_service(db_session)

    resp = client.post(
        "/api/v1/invoices/manual",
        json={
            "customer_id": customer.customer_id,
            "payment_method": "cash",
            "items": [_service_line(service.id)],
        },
        headers=auth_headers(client),
    )
    assert resp.status_code == 422, resp.text


def test_service_line_without_employee_is_rejected_on_quote(client, db_session):
    make_user(db_session)
    customer = _seed_customer(db_session, phone="01002224444")
    service = _seed_service(db_session)

    resp = client.post(
        "/api/v1/invoices/quote",
        json={
            "customer_id": customer.customer_id,
            "payment_method": "cash",
            "items": [_service_line(service.id)],
        },
        headers=auth_headers(client),
    )
    assert resp.status_code == 422, resp.text


def test_service_offer_without_employee_is_rejected(client, db_session):
    make_user(db_session)
    customer = _seed_customer(db_session, phone="01002225555")
    service = _seed_service(db_session)
    offer = Offer(name="Cut Combo", offer_price=Decimal("80"), is_active=True)
    db_session.add(offer)
    db_session.flush()
    db_session.add(OfferService(offer_id=offer.id, service_id=service.id))
    db_session.commit()
    db_session.refresh(offer)

    resp = client.post(
        "/api/v1/invoices/manual",
        json={
            "customer_id": customer.customer_id,
            "payment_method": "cash",
            "items": [
                {
                    "item_type": "offer",
                    "offer_id": offer.id,
                    "quantity": 1,
                    "unit_price": "1",
                }
            ],
        },
        headers=auth_headers(client),
    )
    assert resp.status_code == 422, resp.text


def test_product_only_offer_without_employee_is_still_allowed(client, db_session):
    """Retail bundles perform no service: the exception must survive."""
    make_user(db_session)
    customer = _seed_customer(db_session, phone="01002226666")
    product = Product(
        name="Offer Shampoo", quantity=Decimal("6"), sell_price=Decimal("40")
    )
    offer = Offer(name="Shampoo Duo", offer_price=Decimal("65"), is_active=True)
    db_session.add_all([product, offer])
    db_session.flush()
    db_session.add(OfferProduct(offer_id=offer.id, product_id=product.id, quantity=2))
    db_session.commit()
    db_session.refresh(offer)

    resp = client.post(
        "/api/v1/invoices/quote",
        json={
            "customer_id": customer.customer_id,
            "payment_method": "cash",
            "items": [
                {
                    "item_type": "offer",
                    "offer_id": offer.id,
                    "quantity": 1,
                    "unit_price": "1",
                }
            ],
        },
        headers=auth_headers(client),
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["lines"][0]["item_type"] == "offer"

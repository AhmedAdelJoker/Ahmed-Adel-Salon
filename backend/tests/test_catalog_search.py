"""Server-side catalogue search for the till (q filters)."""

from decimal import Decimal

from app.models.offer import Offer
from app.models.product import Product
from app.models.service import Service
from tests.helpers import auth_headers, make_user


def _seed(db_session):
    make_user(db_session, username="search_cashier", role="cashier")
    db_session.add_all(
        [
            Service(name="Haircut", name_ar="حلاقة شعر", price=Decimal("100")),
            Service(name="Beard Trim", name_ar="تنظيف ذقن", price=Decimal("50")),
            Product(name="Hair Gel", sku="GEL-1", quantity=Decimal("10"), sell_price=Decimal("40")),
            Product(name="Wax", sku="WAX-1", quantity=Decimal("10"), sell_price=Decimal("60")),
            Offer(name="Gel Bundle", name_ar="باقة جل", offer_price=Decimal("70"), is_active=True),
            Offer(name="Wax Bundle", name_ar="باقة واكس", offer_price=Decimal("90"), is_active=True),
        ]
    )
    db_session.commit()


def test_services_q_filters_by_name(client, db_session):
    _seed(db_session)
    headers = auth_headers(client, username="search_cashier")

    hits = client.get("/api/v1/services?q=حلاقة", headers=headers)
    assert hits.status_code == 200, hits.text
    assert [row["name_ar"] for row in hits.json()] == ["حلاقة شعر"]

    all_rows = client.get("/api/v1/services", headers=headers)
    assert len(all_rows.json()) == 2


def test_offers_active_q_filters_by_name(client, db_session):
    _seed(db_session)
    headers = auth_headers(client, username="search_cashier")

    hits = client.get("/api/v1/offers/active?q=جل", headers=headers)
    assert hits.status_code == 200, hits.text
    assert [row["name_ar"] for row in hits.json()] == ["باقة جل"]


def test_products_q_matches_sku(client, db_session):
    _seed(db_session)
    headers = auth_headers(client, username="search_cashier")

    hits = client.get("/api/v1/products?q=WAX-1", headers=headers)
    assert hits.status_code == 200, hits.text
    rows = hits.json()
    rows = rows["items"] if isinstance(rows, dict) else rows
    assert [row["name"] for row in rows] == ["Wax"]

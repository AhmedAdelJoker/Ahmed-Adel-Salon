"""Remaining verified POS audit items (POS-15 / 18 / 21 / 23 / 24).

Each test pins the exact failure the audit described:

* POS-15: the money routes had no quota dependency.
* POS-18: the live stats tile ignored the shift link and the drawer balance
  ignored cash expenses/refunds, so it disagreed with the close figure.
* POS-21: the cashier discount cap answered a bare 403, which the till treated
  as "manager approval will fix it" although a token cannot lift the cap.
* POS-23: role spellings were compared raw in one place and normalized in
  another, and a settings failure silently disabled the shift gate.
* POS-24: the invoice PDF was rendered inside the sale transaction.
"""

from datetime import timedelta
from decimal import Decimal

from app.core.clock import utc_now_naive
from app.models.business_settings import BusinessSettings
from app.models.cash_transaction import CashTransaction
from app.models.expense import Expense
from app.models.invoice import Invoice
from app.models.pos_shift import PosShift
from tests.helpers import auth_headers, make_user
from tests.test_dashboard import _seed_customer
from tests.test_invoice_create import _item, _seed_barber, _seed_service
from tests.test_pos_shift_override import _closed_hours
from tests.test_shift_money_integrity import _open_hours, _shift


def _invoice_row(
    db,
    user,
    shift,
    *,
    amount,
    method="cash",
    minutes_ago=10,
    customer=None,
):
    if customer is None:
        customer = _seed_customer(db, phone=f"0109{shift.id:04d}{minutes_ago:04d}")
    row = Invoice(
        invoice_no=f"INV-REM-{shift.id}-{minutes_ago}",
        customer_id=customer.customer_id,
        created_by_user_id=user.id,
        shift_id=shift.id,
        payment_method=method,
        subtotal_amount=Decimal(str(amount)),
        total_amount=Decimal(str(amount)),
        discount_amount=Decimal("0"),
        created_at=utc_now_naive() - timedelta(minutes=minutes_ago),
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


# --- POS-15: money routes carry an explicit quota --------------------------


def _dependency_names(router, path: str, method: str) -> list[str]:
    for route in router.routes:
        if getattr(route, "path", None) == path and method in getattr(
            route, "methods", set()
        ):
            return [
                getattr(dependency.call, "__name__", "")
                for dependency in route.dependant.dependencies
            ]
    return []


def test_money_routes_are_rate_limited():
    from app.api.v1.endpoints.invoices import router as invoices_router

    manual = _dependency_names(invoices_router, "/invoices/manual", "POST")
    quote = _dependency_names(invoices_router, "/invoices/quote", "POST")

    assert any(name.startswith("rate_limit[pos_checkout]") for name in manual), manual
    assert any(name.startswith("rate_limit[pos_quote]") for name in quote), quote


# --- POS-18: one attribution rule for live, close and drawer ---------------


def test_current_stats_uses_the_same_shift_attribution_as_close(client, db_session):
    cashier = make_user(db_session, username="cashier1", role="cashier")
    other = make_user(db_session, username="manager1", role="manager")
    # An open working-hours window keeps auto_close_expired_shifts from
    # sealing the shift before the stats are read.
    _open_hours(db_session)
    shift = _shift(db_session, cashier, opened_ago_minutes=60, opening_cash="100")
    # A sale raised by someone else but stamped on this shift: it belongs to
    # the drawer, so both stats reads must include it.
    _invoice_row(db_session, other, shift, amount=75, minutes_ago=10)

    headers = auth_headers(client, "cashier1")
    live = client.get("/api/v1/pos-shifts/current/stats", headers=headers)
    by_id = client.get(f"/api/v1/pos-shifts/{shift.id}/stats", headers=headers)

    assert live.status_code == 200, live.text
    assert by_id.status_code == 200, by_id.text
    assert live.json()["stats"]["cash_sales"] == by_id.json()["stats"]["cash_sales"] == 75
    assert (
        live.json()["stats"]["expected_closing_cash"]
        == by_id.json()["stats"]["expected_closing_cash"]
        == 175
    )


def test_total_balance_nets_cash_expenses_and_refunds(client, db_session):
    cashier = make_user(db_session, username="cashier1", role="cashier")
    shift = _shift(db_session, cashier, opened_ago_minutes=60, opening_cash="100")
    _invoice_row(db_session, cashier, shift, amount=200, minutes_ago=30)
    db_session.add(
        Expense(
            amount=Decimal("50"),
            category="supplies",
            status="approved",
            payment_method="cash",
            shift_id=shift.id,
            created_by_user_id=cashier.id,
            created_at=utc_now_naive() - timedelta(minutes=20),
        )
    )
    db_session.add(
        CashTransaction(
            direction="out",
            type="invoice_return",
            amount=Decimal("30"),
            payment_method="cash",
            shift_id=shift.id,
            created_by_user_id=cashier.id,
            transaction_date=utc_now_naive() - timedelta(minutes=10),
        )
    )
    db_session.commit()

    resp = client.get(
        "/api/v1/pos-shifts/total-balance", headers=auth_headers(client, "cashier1")
    )

    assert resp.status_code == 200, resp.text
    # 100 opening + 200 cash sales - 50 expense - 30 refund.
    assert resp.json()["total_balance"] == 220.0


# --- POS-21: the discount cap is not an approval gate ----------------------


def test_discount_cap_returns_its_own_structured_code(client, db_session):
    make_user(db_session)
    db_session.add(
        BusinessSettings(
            salon_name="Test",
            cashier_discount_limit_type="percent",
            cashier_discount_limit_value=Decimal("10"),
        )
    )
    db_session.commit()
    customer = _seed_customer(db_session, phone="01004445555")
    service = _seed_service(db_session)
    barber = _seed_barber(db_session)

    resp = client.post(
        "/api/v1/invoices/manual",
        json={
            "customer_id": customer.customer_id,
            "payment_method": "cash",
            "discount_amount": "50",
            "discount_reason": "اختبار سقف الخصم",
            "items": [_item(service.id, barber.id)],
        },
        headers=auth_headers(client),
    )

    assert resp.status_code == 403, resp.text
    detail = resp.json()["detail"]
    assert detail["code"] == "DISCOUNT_LIMIT_EXCEEDED"
    assert "الخصم" in detail["message"]


# --- POS-23: one role normalization, no silent shift-gate bypass -----------


def test_override_accepts_a_role_spelling_with_surrounding_spaces(client, db_session):
    make_user(db_session, username="manager1", role=" Manager ")
    _closed_hours(db_session)

    resp = client.post(
        "/api/v1/pos-shifts/open",
        json={
            "opening_cash": 50,
            "override_hours": True,
            "override_reason": "جرد",
        },
        headers=auth_headers(client, "manager1"),
    )

    assert resp.status_code == 200, resp.text


def test_shift_gate_settings_failure_is_loud(client, db_session, monkeypatch):
    make_user(db_session)
    customer = _seed_customer(db_session, phone="01004446666")
    service = _seed_service(db_session)
    barber = _seed_barber(db_session)

    def boom(*args, **kwargs):
        raise RuntimeError("settings store unavailable")

    monkeypatch.setattr(
        "app.services.runtime_settings_service.get_runtime_settings", boom
    )

    resp = client.post(
        "/api/v1/invoices/manual",
        json={
            "customer_id": customer.customer_id,
            "payment_method": "cash",
            "items": [_item(service.id, barber.id)],
        },
        headers=auth_headers(client),
    )

    # The old code swallowed this and accepted the sale with the shift check
    # silently disabled; now the cashier is told to retry instead.
    assert resp.status_code == 503, resp.text
    assert db_session.query(Invoice).count() == 0


# --- POS-24: the PDF is rendered after the sale is durable -----------------


def test_pdf_is_rendered_after_the_sale_commits(client, db_session, monkeypatch):
    make_user(db_session)
    customer = _seed_customer(db_session, phone="01004447777")
    service = _seed_service(db_session)
    barber = _seed_barber(db_session)
    seen = {}

    def fake_pdf(**kwargs):
        # A separate session can only see the invoice if the sale already
        # committed -- this is the ordering the fix guarantees.
        seen["invoice_visible"] = (
            db_session.query(Invoice).filter(Invoice.invoice_no.isnot(None)).count()
            > 0
        )
        return None

    monkeypatch.setattr(
        "app.api.v1.endpoints.invoices.generate_invoice_pdf", fake_pdf
    )

    resp = client.post(
        "/api/v1/invoices/manual",
        json={
            "customer_id": customer.customer_id,
            "payment_method": "cash",
            "items": [_item(service.id, barber.id)],
        },
        headers=auth_headers(client),
    )

    assert resp.status_code == 200, resp.text
    assert seen["invoice_visible"] is True

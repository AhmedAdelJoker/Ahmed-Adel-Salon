"""Approving a void must reverse money, stock and loyalty — not just flag it.

Before this, `_apply_approved_request` set `is_voided` and stopped: the
cash stayed in the vault, the shelf stayed deducted, and the customer kept
the visit/spend/points from a sale the salon had given back.
"""

from decimal import Decimal

from app.models.cash_transaction import CashTransaction
from app.models.cashbox_account import CashboxAccount
from app.models.customer import Customer
from app.models.invoice import Invoice
from app.models.product import Product
from tests.helpers import auth_headers, make_user


def _seed_sale(db_session):
    customer = Customer(first_name="Void", last_name="Tester", phone="01077778888")
    product = Product(
        name="Serum",
        quantity=Decimal("10"),
        sell_price=Decimal("50"),
    )
    db_session.add_all([customer, product])
    db_session.commit()
    db_session.refresh(customer)
    db_session.refresh(product)
    return customer, product


def test_approved_void_reverses_cash_stock_and_customer_stats(client, db_session):
    make_user(db_session, username="void_cashier", role="cashier")
    make_user(
        db_session, username="void_manager", password="Manager123", role="manager"
    )
    customer, product = _seed_sale(db_session)
    cashier_headers = auth_headers(client, username="void_cashier")

    sale = client.post(
        "/api/v1/invoices/manual",
        json={
            "customer_id": customer.customer_id,
            "payment_method": "cash",
            "items": [
                {
                    "item_type": "product",
                    "product_id": product.id,
                    "quantity": 2,
                    "unit_price": "50",
                }
            ],
        },
        headers=cashier_headers,
    )
    assert sale.status_code == 200, sale.text
    invoice_id = sale.json()["id"]

    db_session.refresh(product)
    db_session.refresh(customer)
    assert product.quantity == Decimal("8")
    assert customer.visits_count == 1
    assert Decimal(str(customer.lifetime_spend)) == Decimal("100.00")
    vault = (
        db_session.query(CashboxAccount)
        .filter(CashboxAccount.payment_method == "cash")
        .first()
    )
    assert Decimal(str(vault.balance)) == Decimal("100.00")

    requested = client.post(
        f"/api/v1/invoices/{invoice_id}/adjustment-requests",
        json={
            "request_type": "void",
            "reason": "العميل أعاد المنتج في نفس اليوم",
        },
        headers=cashier_headers,
    )
    assert requested.status_code == 201, requested.text
    request_id = requested.json()["id"]

    approved = client.post(
        f"/api/v1/invoice-adjustment-requests/{request_id}/approve",
        json={},
        headers=auth_headers(client, username="void_manager", password="Manager123"),
    )
    assert approved.status_code == 200, approved.text

    invoice = db_session.query(Invoice).filter(Invoice.id == invoice_id).first()
    db_session.refresh(product)
    db_session.refresh(customer)
    db_session.refresh(vault)
    assert invoice.is_voided is True
    assert product.quantity == Decimal("10")
    assert customer.visits_count == 0
    assert Decimal(str(customer.lifetime_spend)) == Decimal("0.00")
    assert Decimal(str(vault.balance)) == Decimal("0.00")

    cash_rows = (
        db_session.query(CashTransaction)
        .filter(
            CashTransaction.reference_type == "invoice",
            CashTransaction.reference_id == invoice_id,
        )
        .all()
    )
    assert cash_rows and all(row.is_voided == 1 for row in cash_rows)

    # A second decision is refused, so nothing can restock twice.
    again = client.post(
        f"/api/v1/invoice-adjustment-requests/{request_id}/approve",
        json={},
        headers=auth_headers(client, username="void_manager", password="Manager123"),
    )
    assert again.status_code == 409, again.text
    db_session.refresh(product)
    assert product.quantity == Decimal("10")


def test_partial_return_reverses_one_unit_and_scales_totals(client, db_session):
    make_user(db_session, username="part_cashier", role="cashier")
    manager = make_user(
        db_session, username="part_manager", password="Manager123", role="manager"
    )
    customer, product = _seed_sale(db_session)
    cashier_headers = auth_headers(client, username="part_cashier")

    sale = client.post(
        "/api/v1/invoices/manual",
        json={
            "customer_id": customer.customer_id,
            "payment_method": "cash",
            "items": [
                {
                    "item_type": "product",
                    "product_id": product.id,
                    "quantity": 2,
                    "unit_price": "50",
                }
            ],
        },
        headers=cashier_headers,
    )
    assert sale.status_code == 200, sale.text
    invoice_id = sale.json()["id"]
    item_id = sale.json()["items"][0]["id"]

    stored = db_session.query(Invoice).filter(Invoice.id == invoice_id).one()
    stored.pdf_path = "generated_invoices/stale-before-return.pdf"
    db_session.commit()

    # Returning more than the line holds (or the remaining qty) is refused
    # at request time.
    too_many = client.post(
        f"/api/v1/invoices/{invoice_id}/adjustment-requests",
        json={
            "request_type": "partial_return",
            "reason": "إرجاع زائد",
            "requested_values": {"lines": [{"invoice_item_id": item_id, "quantity": 3}]},
        },
        headers=cashier_headers,
    )
    assert too_many.status_code == 400, too_many.text

    requested = client.post(
        f"/api/v1/invoices/{invoice_id}/adjustment-requests",
        json={
            "request_type": "partial_return",
            "reason": "العميل أعاد علبة واحدة",
            "requested_values": {"lines": [{"invoice_item_id": item_id, "quantity": 1}]},
        },
        headers=cashier_headers,
    )
    assert requested.status_code == 201, requested.text

    # The refund must land on the drawer that is open NOW, not on the
    # invoice's (closed) shift: the cash physically leaves the current till.
    from app.models.pos_shift import PosShift

    open_shift = PosShift(user_id=manager.id, status="open", opening_cash=Decimal("0"))
    db_session.add(open_shift)
    db_session.commit()
    db_session.refresh(open_shift)

    approved = client.post(
        f"/api/v1/invoice-adjustment-requests/{requested.json()['id']}/approve",
        json={},
        headers=auth_headers(client, username="part_manager", password="Manager123"),
    )
    assert approved.status_code == 200, approved.text

    invoice = db_session.query(Invoice).filter(Invoice.id == invoice_id).first()
    db_session.refresh(product)
    assert invoice.is_voided is False
    assert Decimal(str(invoice.subtotal_amount)) == Decimal("50.00")
    assert Decimal(str(invoice.total_amount)) == Decimal("50.00")
    # The stored PDF was generated from the pre-return totals: its reference
    # must be dropped so the next download/send regenerates it.
    assert invoice.pdf_path is None

    detail = client.get(f"/api/v1/invoices/{invoice_id}", headers=cashier_headers)
    assert detail.status_code == 200, detail.text
    body = detail.json()
    # 100 tendered, 50 returned: the invoice now totals 50, so the derived
    # balance is 0 instead of the old -50 (total - payments).
    assert body["refunded_amount"] == "50.00"
    assert body["net_paid_amount"] == "50.00"
    assert body["balance_due"] == "0.00"
    # 10 - 2 sold + 1 returned.
    assert product.quantity == Decimal("9")

    vault = (
        db_session.query(CashboxAccount)
        .filter(CashboxAccount.payment_method == "cash")
        .first()
    )
    assert Decimal(str(vault.balance)) == Decimal("50.00")

    return_rows = (
        db_session.query(CashTransaction)
        .filter(
            CashTransaction.reference_type == "invoice",
            CashTransaction.reference_id == invoice_id,
            CashTransaction.type == "invoice_return",
        )
        .all()
    )
    assert len(return_rows) == 1
    assert Decimal(str(return_rows[0].amount)) == Decimal("50.00")
    assert return_rows[0].shift_id == open_shift.id

    # The remaining unit can still be returned later (second partial), but
    # requesting two more units now exceeds what is left.
    too_many_after = client.post(
        f"/api/v1/invoices/{invoice_id}/adjustment-requests",
        json={
            "request_type": "partial_return",
            "reason": "محاولة ثانية",
            "requested_values": {"lines": [{"invoice_item_id": item_id, "quantity": 2}]},
        },
        headers=cashier_headers,
    )
    assert too_many_after.status_code == 400, too_many_after.text

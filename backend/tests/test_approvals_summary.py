"""The one summary request that feeds the approval center's badges."""

from decimal import Decimal

from app.models.customer import Customer
from app.models.discount_approval_request import DiscountApprovalRequest
from app.models.employee import Employee
from app.models.expense import Expense
from app.models.expense_edit_request import ExpenseEditRequest
from app.models.invoice import Invoice
from app.models.invoice_adjustment_request import InvoiceAdjustmentRequest
from app.models.payroll_record import PayrollRecord
from tests.helpers import auth_headers, make_user


def _seed(db_session):
    make_user(db_session, username="sum_owner", role="owner")
    cashier = make_user(db_session, username="sum_cashier", role="cashier")

    customer = Customer(first_name="عميل", last_name="ملخص", phone="01077777775")
    db_session.add(customer)
    db_session.flush()
    invoice = Invoice(invoice_no="INV-SUM-1", customer_id=customer.customer_id)
    db_session.add(invoice)
    db_session.flush()

    employee = Employee(
        full_name="Summary Employee",
        phone_primary="01077777776",
        job_title="barber",
        is_active=True,
    )
    db_session.add(employee)
    db_session.flush()

    expense = Expense(
        amount=Decimal("50"),
        category="تشغيل",
        status="approved",
        created_by_user_id=cashier.id,
    )
    db_session.add(expense)
    db_session.flush()

    def payroll(month: int, status: str) -> PayrollRecord:
        return PayrollRecord(
            employee_id=employee.id,
            employee_name_snapshot=employee.full_name,
            period_month=month,
            period_year=2026,
            base_salary=Decimal("1000"),
            net_salary=Decimal("1000"),
            status=status,
        )

    open_adjustment = InvoiceAdjustmentRequest(
        invoice_id=invoice.id,
        requested_by_user_id=cashier.id,
        request_type="discount",
        reason="معلق",
        status="pending",
    )
    draft_payroll = payroll(11, "draft")
    open_discount = DiscountApprovalRequest(
        invoice_id=invoice.id,
        requested_by_user_id=cashier.id,
        requested_discount_amount=Decimal("5"),
        status="pending",
    )
    db_session.add_all(
        [
            # open items: exactly one per queue
            open_adjustment,
            Expense(
                amount=Decimal("20"),
                category="تشغيل",
                status="pending_audit",
                created_by_user_id=cashier.id,
            ),
            draft_payroll,
            ExpenseEditRequest(
                expense_id=expense.id,
                requested_by_user_id=cashier.id,
                reason="تعديل",
                status="pending_manager",
            ),
            open_discount,
            # closed items must not count
            InvoiceAdjustmentRequest(
                invoice_id=invoice.id,
                requested_by_user_id=cashier.id,
                request_type="discount",
                reason="مرفوض",
                status="rejected",
            ),
            payroll(10, "paid"),
            DiscountApprovalRequest(
                invoice_id=invoice.id,
                requested_by_user_id=cashier.id,
                requested_discount_amount=Decimal("3"),
                status="rejected",
            ),
        ]
    )
    db_session.commit()
    return {
        "adjustment": open_adjustment,
        "payroll": draft_payroll,
        "discount": open_discount,
        "cashier": cashier,
    }


def test_summary_counts_open_items_across_queues(client, db_session):
    _seed(db_session)
    headers = auth_headers(client, username="sum_owner")

    response = client.get("/api/v1/approvals/summary", headers=headers)

    assert response.status_code == 200, response.text
    assert response.json() == {
        "adjustments": 1,
        "expenses": 1,
        "payroll": 1,
        "expenseEdits": 1,
        "discounts": 1,
        "total": 5,
    }


def test_summary_requires_a_management_role(client, db_session):
    _seed(db_session)
    headers = auth_headers(client, username="sum_cashier")

    response = client.get("/api/v1/approvals/summary", headers=headers)

    assert response.status_code == 403


def test_list_normalizes_each_queue_into_one_envelope(client, db_session):
    _seed(db_session)
    headers = auth_headers(client, username="sum_owner")

    response = client.get("/api/v1/approvals?kind=payroll", headers=headers)

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["total"] == 1
    assert body["page"] == 1
    item = body["items"][0]
    assert item["kind"] == "payroll"
    # The payroll schema emits camelCase aliases; the normalized payload is
    # snake_case like every other queue.
    assert item["payload"]["employee_name"] == "Summary Employee"
    assert item["payload"]["period_month"] == 11


def test_detail_returns_the_domain_payload(client, db_session):
    seeded = _seed(db_session)
    headers = auth_headers(client, username="sum_owner")

    response = client.get(
        f"/api/v1/approvals/discounts/{seeded['discount'].id}", headers=headers
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["kind"] == "discounts"
    assert body["payload"]["invoice_no"] == "INV-SUM-1"


def test_unknown_kind_is_rejected(client, db_session):
    _seed(db_session)
    headers = auth_headers(client, username="sum_owner")

    response = client.get("/api/v1/approvals?kind=nope", headers=headers)

    assert response.status_code == 422


def test_approval_views_are_owned_and_listed(client, db_session):
    _seed(db_session)
    headers = auth_headers(client, username="sum_owner")

    created = client.post(
        "/api/v1/saved-views",
        json={
            "kind": "approvals",
            "name": "طلبات الخصم القديمة",
            "payload": {"tab": "discounts", "sort": "oldest", "overdue": True},
        },
        headers=headers,
    )
    assert created.status_code == 201, created.text

    listed = client.get("/api/v1/saved-views?kind=approvals", headers=headers)
    assert listed.status_code == 200, listed.text
    assert [view["name"] for view in listed.json()] == ["طلبات الخصم القديمة"]


def test_search_and_sort_run_on_the_shared_projection(client, db_session):
    seeded = _seed(db_session)
    headers = auth_headers(client, username="sum_owner")

    # The invoice number lives in the discounts member's search column.
    by_invoice = client.get(
        "/api/v1/approvals?kind=discounts&q=INV-SUM-1", headers=headers
    )
    assert by_invoice.status_code == 200, by_invoice.text
    assert by_invoice.json()["total"] == 1

    # The employee name lives in the payroll member's search column.
    by_employee = client.get(
        "/api/v1/approvals?kind=payroll&q=Summary%20Employee", headers=headers
    )
    assert by_employee.json()["total"] == 1

    miss = client.get("/api/v1/approvals?kind=payroll&q=no-such-name", headers=headers)
    assert miss.json()["total"] == 0

    # A second, larger pending expense proves the amount sort is server-side.
    db_session.add(
        Expense(
            amount=Decimal("90"),
            category="تشغيل",
            status="pending_audit",
            created_by_user_id=seeded["cashier"].id,
        )
    )
    db_session.commit()

    sorted_by_amount = client.get(
        "/api/v1/approvals?kind=expenses&sort=amount", headers=headers
    )
    amounts = [float(item["payload"]["amount"]) for item in sorted_by_amount.json()["items"]]
    assert len(amounts) == 2
    assert amounts == sorted(amounts, reverse=True)

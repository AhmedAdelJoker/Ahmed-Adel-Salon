"""SLA escalation for stale approval requests (`approval_sla_service`).

The daily sweep must notify exactly the reviewers who can act, only for
items older than the SLA, and never twice in the same day.
"""

from datetime import timedelta
from decimal import Decimal

from app.core.clock import utc_now_naive
from app.models.customer import Customer
from app.models.discount_approval_request import DiscountApprovalRequest
from app.models.employee import Employee
from app.models.expense import Expense
from app.models.expense_edit_request import ExpenseEditRequest
from app.models.invoice import Invoice
from app.models.invoice_adjustment_request import InvoiceAdjustmentRequest
from app.models.notification import Notification
from app.models.payroll_record import PayrollRecord
from app.services.approval_sla_service import SLA_TITLE, escalate_stale_approvals
from tests.helpers import make_user


def _stale(days: int = 3):
    return utc_now_naive() - timedelta(days=days)


def _seed(db_session):
    owner = make_user(db_session, username="sla_owner", role="owner")
    manager = make_user(db_session, username="sla_manager", role="manager")
    cashier = make_user(db_session, username="sla_cashier", role="cashier")
    customer = Customer(first_name="عميل", last_name="اختبار", phone="01077777771")
    db_session.add(customer)
    db_session.flush()
    invoice = Invoice(invoice_no="INV-SLA-1", customer_id=customer.customer_id)
    db_session.add(invoice)
    db_session.flush()
    return owner, manager, cashier, invoice


def test_escalates_only_stale_items_to_eligible_reviewers(db_session):
    owner, manager, cashier, invoice = _seed(db_session)
    # Two pending adjustments need two invoices: the partial unique index
    # (INV-12) allows only one pending request per invoice.
    fresh_invoice = Invoice(invoice_no="INV-SLA-2", customer_id=invoice.customer_id)
    db_session.add(fresh_invoice)
    db_session.flush()
    db_session.add_all(
        [
            InvoiceAdjustmentRequest(
                invoice_id=invoice.id,
                requested_by_user_id=cashier.id,
                request_type="discount",
                reason="خصم",
                status="pending",
                created_at=_stale(),
            ),
            InvoiceAdjustmentRequest(
                invoice_id=fresh_invoice.id,
                requested_by_user_id=cashier.id,
                request_type="discount",
                reason="حديث",
                status="pending",
                created_at=utc_now_naive(),
            ),
            Expense(
                amount=Decimal("50"),
                category="تشغيل",
                status="pending_audit",
                created_by_user_id=cashier.id,
                created_at=_stale(),
            ),
            Expense(
                amount=Decimal("70"),
                category="تشغيل",
                status="pending_audit",
                created_by_user_id=cashier.id,
                created_at=_stale(days=1),
            ),
        ]
    )
    expense = Expense(
        amount=Decimal("10"),
        category="تشغيل",
        status="approved",
        created_by_user_id=cashier.id,
    )
    db_session.add(expense)
    db_session.flush()
    db_session.add_all(
        [
            ExpenseEditRequest(
                expense_id=expense.id,
                requested_by_user_id=cashier.id,
                reason="تعديل",
                status="pending_manager",
                created_at=_stale(),
            ),
            ExpenseEditRequest(
                expense_id=expense.id,
                requested_by_user_id=cashier.id,
                reason="تعديل مالك",
                status="pending_owner",
                manager_reviewed_by_user_id=manager.id,
                created_at=_stale(),
            ),
        ]
    )
    db_session.commit()

    result = escalate_stale_approvals(db_session)

    # 1 stale adjustment + 1 stale expense + 2 stale edits; fresh excluded.
    assert result["stale"] == 4
    assert result["notified"] == 2

    notes = db_session.query(Notification).filter(Notification.title == SLA_TITLE).all()
    by_user = {note.user_id: note for note in notes}
    assert set(by_user) == {owner.id, manager.id}
    # The owner-stage line reaches only owners/admins.
    assert "اعتماد المالك" in by_user[owner.id].message
    assert "اعتماد المالك" not in by_user[manager.id].message
    assert "مراجعة المدير" in by_user[manager.id].message


def test_second_run_same_day_does_not_renotify(db_session):
    owner, manager, cashier, invoice = _seed(db_session)
    db_session.add(
        InvoiceAdjustmentRequest(
            invoice_id=invoice.id,
            requested_by_user_id=cashier.id,
            request_type="discount",
            reason="خصم",
            status="pending",
            created_at=_stale(),
        )
    )
    db_session.commit()

    first = escalate_stale_approvals(db_session)
    second = escalate_stale_approvals(db_session)

    assert first["notified"] == 2
    assert second["notified"] == 0


def test_no_stale_items_no_notifications(db_session):
    _seed(db_session)

    result = escalate_stale_approvals(db_session)

    assert result == {
        "stale": 0,
        "adjustments": 0,
        "expenses": 0,
        "expense_edits": 0,
        "discounts": 0,
        "payroll": 0,
        "notified": 0,
    }


def test_escalates_discount_and_payroll_queues(db_session):
    """The two queues the approvals center shows but the sweep ignored."""
    owner, manager, cashier, invoice = _seed(db_session)
    employee = Employee(
        full_name="SLA Employee",
        phone_primary="01077777772",
        job_title="barber",
        is_active=True,
    )
    db_session.add(employee)
    db_session.flush()
    db_session.add_all(
        [
            DiscountApprovalRequest(
                invoice_id=invoice.id,
                requested_by_user_id=cashier.id,
                requested_discount_amount=Decimal("25"),
                status="pending",
                created_at=_stale(),
            ),
            PayrollRecord(
                employee_id=employee.id,
                employee_name_snapshot=employee.full_name,
                period_month=11,
                period_year=2026,
                base_salary=Decimal("1000"),
                net_salary=Decimal("1000"),
                status="draft",
                created_at=_stale(),
            ),
        ]
    )
    db_session.commit()

    result = escalate_stale_approvals(db_session)

    assert result["discounts"] == 1
    assert result["payroll"] == 1
    assert result["stale"] == 2
    assert result["notified"] == 2

    notes = db_session.query(Notification).filter(Notification.title == SLA_TITLE).all()
    by_user = {note.user_id: note for note in notes}
    assert set(by_user) == {owner.id, manager.id}
    for note in by_user.values():
        assert "اعتمادات خصم" in note.message
        assert "كشوف رواتب" in note.message

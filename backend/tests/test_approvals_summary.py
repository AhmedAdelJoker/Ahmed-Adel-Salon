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
    calculated_payroll = payroll(11, "calculated")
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
            calculated_payroll,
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
            payroll(12, "draft"),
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
        "payroll": calculated_payroll,
        "discount": open_discount,
        "cashier": cashier,
    }


def test_summary_counts_open_items_across_queues(client, db_session):
    _seed(db_session)
    headers = auth_headers(client, username="sum_owner")

    response = client.get("/api/v1/approvals/summary", headers=headers)

    assert response.status_code == 200, response.text
    body = response.json()
    queues = ("adjustments", "expenses", "payroll", "expenseEdits", "discounts")
    assert {key: body[key] for key in queues} == {key: 1 for key in queues}
    assert body["total"] == 5
    # Additive keys: no row is old in this seed, and every queue has an oldest.
    assert body["overdue"] == {key: 0 for key in queues}
    assert set(body["oldest"]) == set(queues)
    assert all(body["oldest"][key] for key in queues)


def test_summary_reports_overdue_from_the_whole_queue(client, db_session):
    from datetime import timedelta

    from app.core.clock import utc_now_naive

    _seed(db_session)
    first_invoice = db_session.query(Invoice).first()
    # The seeded adjustment is pending on the first invoice; a second pending
    # row needs its own invoice (INV-12 partial unique index).
    old_invoice = Invoice(invoice_no="INV-SUM-OLD", customer_id=first_invoice.customer_id)
    db_session.add(old_invoice)
    db_session.flush()
    old = InvoiceAdjustmentRequest(
        invoice_id=old_invoice.id,
        requested_by_user_id=db_session.query(Expense).first().created_by_user_id,
        request_type="discount",
        reason="قديم",
        status="pending",
        created_at=utc_now_naive() - timedelta(days=3),
    )
    db_session.add(old)
    db_session.commit()

    response = client.get(
        "/api/v1/approvals/summary",
        headers=auth_headers(client, username="sum_owner"),
    )

    body = response.json()
    assert body["overdue"]["adjustments"] == 1
    assert body["oldest"]["adjustments"].startswith(str(old.created_at.date()))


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


def test_search_treats_like_wildcards_as_literal_text(client, db_session):
    """APPR-17: `%` and `_` typed in the search box are characters, not wildcards."""
    _seed(db_session)
    headers = auth_headers(client, username="sum_owner")

    # Nothing in the seeded adjustment contains a literal `%`, and no field
    # says `INV_SUM`: unescaped, `%` matches every row and `_` matches the `-`
    # in `INV-SUM-1`.
    for wildcard in ("%", "INV_SUM"):
        response = client.get(
            "/api/v1/approvals",
            params={"kind": "adjustments", "q": wildcard},
            headers=headers,
        )
        assert response.status_code == 200, response.text
        assert response.json()["total"] == 0, (wildcard, response.text)


def test_list_page_serializes_payloads_in_one_batch_per_kind(client, db_session):
    """APPR-08: a full page must not run one getter query per row.

    Counts the SQL statements that touch the expenses table during one list
    request. A 20-row page is count + page + one eager batch; the old loop was
    count + page + one getter per row (plus one lazy user load per row from
    ExpenseRead).
    """
    from sqlalchemy import event

    seeded = _seed(db_session)
    db_session.add_all(
        [
            Expense(
                amount=Decimal("10"),
                category="تشغيل",
                status="pending_audit",
                created_by_user_id=seeded["cashier"].id,
            )
            for _ in range(20)
        ]
    )
    db_session.commit()
    headers = auth_headers(client, username="sum_owner")

    statements: list[str] = []

    def capture(conn, cursor, statement, parameters, context, executemany):
        statements.append(statement)

    engine = db_session.get_bind()
    event.listen(engine, "before_cursor_execute", capture)
    try:
        response = client.get(
            "/api/v1/approvals?kind=expenses&size=20", headers=headers
        )
    finally:
        event.remove(engine, "before_cursor_execute", capture)

    assert response.status_code == 200, response.text
    body = response.json()
    # _seed already left one pending expense; the page is capped at 20.
    assert body["total"] == 21
    assert len(body["items"]) == 20
    expense_selects = [s for s in statements if "from expenses" in s.lower()]
    assert len(expense_selects) <= 3, expense_selects


def test_duplicate_decision_event_is_recorded_once(db_session):
    """APPR-09: recording the same decision twice keeps a single event."""
    from app.models.approval_event import ApprovalEvent
    from app.services.approval_events import record_approval_event

    decision = dict(
        kind="payroll",
        source_id=7,
        action="audit",
        from_status="calculated",
        to_status="audited",
    )
    first = record_approval_event(db_session, **decision)
    # Same transaction, not flushed yet (the session runs autoflush=False).
    second = record_approval_event(db_session, **decision)
    assert second is first
    db_session.commit()

    # Same decision after it was committed: reuse the stored row.
    third = record_approval_event(db_session, **decision)
    db_session.commit()
    assert third.id == first.id

    events = (
        db_session.query(ApprovalEvent)
        .filter(ApprovalEvent.kind == "payroll", ApprovalEvent.source_id == 7)
        .all()
    )
    assert len(events) == 1

    # A different move on the same row is a different decision and is kept.
    record_approval_event(
        db_session,
        kind="payroll",
        source_id=7,
        action="cancel",
        from_status="audited",
        to_status="cancelled",
    )
    db_session.commit()
    assert (
        db_session.query(ApprovalEvent)
        .filter(ApprovalEvent.kind == "payroll", ApprovalEvent.source_id == 7)
        .count()
        == 2
    )


def test_page_access_revocation_is_enforced_on_approval_reads(client, db_session):
    """APPR-18: a revoked page is enforced by the API, not only hidden in the UI."""
    seeded = _seed(db_session)
    owner = make_user(db_session, username="sum_owner_revoked", role="owner")
    owner.permissions = {"/approvals": False}
    db_session.commit()
    headers = auth_headers(client, username="sum_owner_revoked")

    urls = (
        "/api/v1/approvals/summary",
        "/api/v1/approvals?kind=adjustments",
        f"/api/v1/approvals/adjustments/{seeded['adjustment'].id}",
    )
    for url in urls:
        response = client.get(url, headers=headers)
        assert response.status_code == 403, (url, response.text)

    # An explicit grant never escalates beyond the role gate, but it does
    # stop revoking: the same owner reads again.
    owner.permissions = {"/approvals": True}
    db_session.commit()
    assert client.get(urls[0], headers=headers).status_code == 200


def test_approval_events_are_append_only_in_the_orm(db_session):
    """APPR-10 (application half): the ORM refuses UPDATE/DELETE on the log."""
    import pytest

    from app.models.approval_event import AppendOnlyViolation, ApprovalEvent
    from app.services.approval_events import record_approval_event

    event_row = record_approval_event(
        db_session,
        kind="expenses",
        source_id=1,
        action="reject",
        from_status="pending_audit",
        to_status="rejected",
        note="first",
    )
    db_session.commit()

    event_row.note = "rewritten"
    with pytest.raises(AppendOnlyViolation):
        db_session.commit()
    db_session.rollback()

    stored = db_session.get(ApprovalEvent, event_row.id)
    with pytest.raises(AppendOnlyViolation):
        db_session.delete(stored)
        db_session.commit()
    db_session.rollback()

    assert db_session.get(ApprovalEvent, event_row.id).note == "first"


def test_list_retries_when_a_source_row_vanishes(client, db_session, monkeypatch):
    """APPR-16: the envelope must not keep a total for a row it cannot show."""
    from app.api.v1.endpoints import approvals as approvals_module

    seeded = _seed(db_session)
    # A second pending adjustment must live on another invoice: the partial
    # unique index (INV-12) allows one pending request per invoice.
    first_invoice = db_session.get(Invoice, seeded["adjustment"].invoice_id)
    second_invoice = Invoice(invoice_no="INV-SUM-2", customer_id=first_invoice.customer_id)
    db_session.add(second_invoice)
    db_session.flush()
    second = InvoiceAdjustmentRequest(
        invoice_id=second_invoice.id,
        requested_by_user_id=seeded["cashier"].id,
        request_type="discount",
        reason="ثانٍ",
        status="pending",
    )
    db_session.add(second)
    db_session.commit()
    headers = auth_headers(client, username="sum_owner")

    original = approvals_module._load_items
    calls = {"count": 0}

    def racing_loader(kind, db, user, ids):
        calls["count"] += 1
        if calls["count"] == 1:
            # The row was on the UNION page, then its domain deleted it before
            # the payload batch read it -- exactly the APPR-16 gap.
            db.query(InvoiceAdjustmentRequest).filter(
                InvoiceAdjustmentRequest.id == seeded["adjustment"].id
            ).delete()
            db.commit()
            return {}
        return original(kind, db, user, ids)

    monkeypatch.setattr(approvals_module, "_load_items", racing_loader)

    response = client.get("/api/v1/approvals?kind=adjustments", headers=headers)

    assert response.status_code == 200, response.text
    body = response.json()
    # The page was re-read after the race: one row remains and the total says 1.
    assert calls["count"] == 2
    assert body["total"] == 1
    assert [item["id"] for item in body["items"]] == [second.id]

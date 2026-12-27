from datetime import date

from app.crud.core_business import create_cash_transaction
from app.models.approval_event import ApprovalEvent
from app.models.employee import Employee
from app.models.expense import Expense
from tests.helpers import auth_headers, make_user


def _owner_headers(client, db_session):
    make_user(db_session, username="owner1", role="owner")
    return auth_headers(client, username="owner1")


def _seed_barber(db_session, name="Payroll Barber", phone="01006007000", base_salary=0):
    from decimal import Decimal

    barber = Employee(
        full_name=name,
        phone_primary=phone,
        job_title="barber",
        is_active=True,
        base_salary=Decimal(str(base_salary)),
    )
    db_session.add(barber)
    db_session.commit()
    db_session.refresh(barber)
    return barber


def _period():
    today = date.today()
    return {"month": today.month, "year": today.year}


def test_calculate_forbidden_for_cashier(client, db_session):
    make_user(db_session, role="cashier")
    resp = client.post("/api/v1/payroll/calculate", json=_period(), headers=auth_headers(client))
    assert resp.status_code == 403


def test_calculate_creates_records(client, db_session):
    headers = _owner_headers(client, db_session)
    barber = _seed_barber(db_session)

    resp = client.post("/api/v1/payroll/calculate", json=_period(), headers=headers)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert len(body) == 1
    assert body[0]["employeeId"] == barber.id
    assert body[0]["status"] == "calculated"


def test_pay_creates_expense_and_locks_double_pay(client, db_session):
    headers = _owner_headers(client, db_session)
    # Phase 1: a zero-net record pays nothing and books no expense
    # (ck_expenses_amount_positive) — give the barber a real salary so
    # this test exercises the expense-creating path it is named for.
    _seed_barber(db_session, base_salary=5000)

    calc = client.post("/api/v1/payroll/calculate", json=_period(), headers=headers)
    assert calc.status_code == 200, calc.text
    payroll_id = calc.json()[0]["id"]
    create_cash_transaction(
        db_session,
        direction="in",
        amount=100000,
        transaction_type="opening_balance",
    )

    before = db_session.query(Expense).count()
    paid = client.post(f"/api/v1/payroll/{payroll_id}/pay", headers=headers)
    assert paid.status_code == 200, paid.text
    assert paid.json()["status"] == "paid"
    assert db_session.query(Expense).count() == before + 1

    again = client.post(f"/api/v1/payroll/{payroll_id}/pay", headers=headers)
    assert again.status_code == 400


def test_cancel_payroll(client, db_session):
    headers = _owner_headers(client, db_session)
    _seed_barber(db_session)

    calc = client.post("/api/v1/payroll/calculate", json=_period(), headers=headers)
    payroll_id = calc.json()[0]["id"]

    cancelled = client.post(
        f"/api/v1/payroll/{payroll_id}/cancel",
        json={"manager_note": "كشف مكرر لشهر سابق"},
        headers=headers,
    )
    assert cancelled.status_code == 200, cancelled.text
    assert cancelled.json()["status"] == "cancelled"

    event = (
        db_session.query(ApprovalEvent)
        .filter(
            ApprovalEvent.kind == "payroll",
            ApprovalEvent.source_id == payroll_id,
            ApprovalEvent.action == "cancel",
        )
        .one()
    )
    assert event.note == "كشف مكرر لشهر سابق"


def test_pay_missing_payroll_404(client, db_session):
    headers = _owner_headers(client, db_session)
    resp = client.post("/api/v1/payroll/999999/pay", headers=headers)
    assert resp.status_code == 404

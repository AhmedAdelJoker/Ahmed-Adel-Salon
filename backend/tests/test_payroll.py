from datetime import datetime
from decimal import Decimal

from app.crud.core_business import create_cash_transaction, get_cash_balance
from app.models.cash_transaction import CashTransaction
from app.models.employee import Employee
from app.models.expense import Expense
from app.models.month_closure import MonthClosure
from app.models.salary_advance import SalaryAdvance
from tests.helpers import auth_headers, make_user


def _advance_employee(db_session):
    employee = Employee(
        full_name="Advance Employee",
        phone_primary="01005554444",
        job_title="barber",
    )
    db_session.add(employee)
    db_session.commit()
    db_session.refresh(employee)
    return employee


def test_list_payroll_requires_auth(client):
    resp = client.get("/api/v1/payroll")
    assert resp.status_code in (401, 403)


def test_list_payroll_forbidden_for_cashier(client, db_session):
    make_user(db_session, role="cashier")
    resp = client.get("/api/v1/payroll", headers=auth_headers(client))
    assert resp.status_code == 403


def test_list_payroll_empty_for_owner(client, db_session):
    make_user(db_session, username="owner1", role="owner")
    headers = auth_headers(client, username="owner1")
    resp = client.get("/api/v1/payroll", headers=headers)
    assert resp.status_code == 200, resp.text
    assert resp.json() == []


def test_create_salary_advance_creates_linked_expense(client, db_session):
    owner = make_user(db_session, username="owner1", role="owner")
    headers = auth_headers(client, username="owner1")
    employee = _advance_employee(db_session)
    create_cash_transaction(
        db_session,
        direction="in",
        amount=1000,
        transaction_type="opening_balance",
        user_id=owner.id,
    )

    response = client.post(
        "/api/v1/salary-advances",
        json={"employee_id": employee.id, "amount": "250"},
        headers=headers,
    )

    assert response.status_code == 201, response.text
    advance_id = response.json()["id"]
    expense = (
        db_session.query(Expense)
        .filter(
            Expense.reference_type == "salary_advance",
            Expense.reference_id == advance_id,
        )
        .one()
    )
    assert expense.amount == 250


def test_closed_month_rejects_salary_advance_creation(client, db_session):
    owner = make_user(db_session, username="owner1", role="owner")
    headers = auth_headers(client, username="owner1")
    employee = _advance_employee(db_session)
    create_cash_transaction(
        db_session,
        direction="in",
        amount=1000,
        transaction_type="opening_balance",
        user_id=owner.id,
    )
    db_session.add(
        MonthClosure(
            year=2025,
            month=1,
            closed_at=datetime(2025, 2, 1),
        )
    )
    db_session.commit()
    balance_before = get_cash_balance(db_session, "cash")
    cash_count_before = db_session.query(CashTransaction).count()

    response = client.post(
        "/api/v1/salary-advances",
        json={
            "employee_id": employee.id,
            "amount": "250.00",
            "advance_date": "2025-01-10T12:00:00",
        },
        headers=headers,
    )

    assert response.status_code == 400, response.text
    assert "معتمد" in response.json()["detail"]
    assert db_session.query(SalaryAdvance).count() == 0
    assert db_session.query(Expense).count() == 0
    assert db_session.query(CashTransaction).count() == cash_count_before
    assert get_cash_balance(db_session, "cash") == balance_before


def test_closed_month_rejects_advance_deletion_and_preserves_linked_expense(
    client, db_session
):
    owner = make_user(db_session, username="owner1", role="owner")
    headers = auth_headers(client, username="owner1")
    employee = _advance_employee(db_session)
    create_cash_transaction(
        db_session,
        direction="in",
        amount=1000,
        transaction_type="opening_balance",
        user_id=owner.id,
    )
    created = client.post(
        "/api/v1/salary-advances",
        json={
            "employee_id": employee.id,
            "amount": "250.00",
            "advance_date": "2025-01-10T12:00:00",
        },
        headers=headers,
    )
    assert created.status_code == 201, created.text
    advance_id = created.json()["id"]
    expense = (
        db_session.query(Expense)
        .filter(
            Expense.reference_type == "salary_advance",
            Expense.reference_id == advance_id,
        )
        .one()
    )
    expense_id = expense.id
    db_session.add(
        MonthClosure(
            year=2025,
            month=1,
            closed_at=datetime(2025, 2, 1),
        )
    )
    db_session.commit()
    balance_before = get_cash_balance(db_session, "cash")
    cash_count_before = db_session.query(CashTransaction).count()

    response = client.delete(f"/api/v1/salary-advances/{advance_id}", headers=headers)

    assert response.status_code == 400, response.text
    assert "معتمد" in response.json()["detail"]
    db_session.expire_all()
    advance = db_session.query(SalaryAdvance).filter_by(id=advance_id).one()
    expense = db_session.query(Expense).filter_by(id=expense_id).one()
    assert advance.amount == Decimal("250.00")
    assert advance.is_deducted is False
    assert expense.amount == Decimal("250.00")
    assert expense.reference_type == "salary_advance"
    assert expense.reference_id == advance_id
    assert (
        db_session.query(CashTransaction)
        .filter(
            CashTransaction.reference_type == "salary_advance",
            CashTransaction.reference_id == advance_id,
            CashTransaction.type == "salary_advance_reversal",
        )
        .count()
        == 0
    )
    assert db_session.query(CashTransaction).count() == cash_count_before
    assert get_cash_balance(db_session, "cash") == balance_before

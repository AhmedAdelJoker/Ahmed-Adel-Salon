"""Daily expiry reminders (contracts + documents) — service-level tests."""

from datetime import date, timedelta
from decimal import Decimal

from app.core.clock import salon_now, utc_now_naive
from app.models.employee import Employee
from app.models.employee_document import EmployeeDocument
from app.models.notification import Notification
from app.services.expiry_reminders_service import REMINDER_TITLE, send_expiry_reminders
from tests.helpers import make_user


def _employee(db_session, *, name: str, phone: str, contract_end=None, status="active"):
    employee = Employee(
        full_name=name,
        phone_primary=phone,
        job_title="barber",
        status=status,
        contract_end_date=contract_end,
    )
    db_session.add(employee)
    db_session.flush()
    return employee


def test_reminds_only_about_upcoming_expiries(db_session):
    owner = make_user(db_session, username="exp_owner", role="owner")
    manager = make_user(db_session, username="exp_manager", role="manager")
    cashier = make_user(db_session, username="exp_cashier", role="cashier")
    today = salon_now().date()

    soon = _employee(
        db_session, name="عقد قريب", phone="01088888881", contract_end=today + timedelta(days=10)
    )
    _employee(
        db_session, name="عقد بعيد", phone="01088888882", contract_end=today + timedelta(days=90)
    )
    _employee(
        db_session,
        name="عقد منتهٍ",
        phone="01088888883",
        contract_end=today - timedelta(days=2),
    )
    _employee(
        db_session,
        name=" future resigned ",
        phone="01088888884",
        contract_end=today + timedelta(days=5),
        status="resigned",
    )
    db_session.add(
        EmployeeDocument(
            employee_id=soon.id,
            title="بطاقة صحية",
            file_url="/api/v1/employees/documents/1/download",
            expiry_date=utc_now_naive() + timedelta(days=5),
        )
    )
    db_session.commit()

    result = send_expiry_reminders(db_session)

    assert result["contracts"] == 1
    assert result["documents"] == 1
    assert result["notified"] == 2

    notes = db_session.query(Notification).filter(Notification.title == REMINDER_TITLE).all()
    assert {note.user_id for note in notes} == {owner.id, manager.id}
    assert cashier.id not in {note.user_id for note in notes}
    assert "عقد قريب" in notes[0].message
    assert "بطاقة صحية" in notes[0].message


def test_second_run_same_day_does_not_renotify(db_session):
    make_user(db_session, username="exp_owner2", role="owner")
    today = salon_now().date()
    _employee(
        db_session, name="عقد", phone="01088888885", contract_end=today + timedelta(days=3)
    )
    db_session.commit()

    first = send_expiry_reminders(db_session)
    second = send_expiry_reminders(db_session)

    assert first["notified"] == 1
    assert second["notified"] == 0


def test_nothing_expiring_no_notifications(db_session):
    make_user(db_session, username="exp_owner3", role="owner")

    result = send_expiry_reminders(db_session)

    assert result == {"contracts": 0, "documents": 0, "notified": 0}


def test_suspended_contracts_count_but_resigned_documents_do_not(db_session):
    make_user(db_session, username="exp_owner4", role="owner")
    today = salon_now().date()

    suspended = _employee(
        db_session,
        name="عقد موقوف",
        phone="01088888886",
        contract_end=today + timedelta(days=7),
        status="suspended",
    )
    resigned = _employee(
        db_session,
        name="مؤرشف له مستند",
        phone="01088888887",
        status="resigned",
    )
    db_session.add(
        EmployeeDocument(
            employee_id=resigned.id,
            title="بطاقة مؤرشف",
            file_url="/api/v1/employees/documents/2/download",
            expiry_date=utc_now_naive() + timedelta(days=5),
        )
    )
    db_session.commit()

    result = send_expiry_reminders(db_session)

    assert result["contracts"] == 1
    assert result["documents"] == 0
    assert suspended.full_name == "عقد موقوف"


def test_consumption_endpoint_counts_recent_removals(client, db_session):
    from tests.helpers import auth_headers, make_user
    from app.models.inventory_log import InventoryLog
    from app.models.product import Product

    make_user(db_session, username="cons_owner", role="owner")
    product = Product(name="شامبو", quantity=Decimal("10"), weight=Decimal("1"))
    db_session.add(product)
    db_session.flush()
    now = utc_now_naive()
    db_session.add_all(
        [
            InventoryLog(
                product_id=product.id,
                change_amount=Decimal("-5"),
                type="remove",
                created_at=now - timedelta(days=2),
            ),
            InventoryLog(
                product_id=product.id,
                change_amount=Decimal("-40"),
                type="remove",
                created_at=now - timedelta(days=60),
            ),
            InventoryLog(
                product_id=product.id,
                change_amount=Decimal("20"),
                type="add",
                created_at=now - timedelta(days=1),
            ),
        ]
    )
    db_session.commit()

    resp = client.get(
        "/api/v1/products/consumption",
        params={"days": 30},
        headers=auth_headers(client, "cons_owner"),
    )
    assert resp.status_code == 200, resp.text
    items = {row["product_id"]: row["consumed"] for row in resp.json()["items"]}
    assert items[product.id] == 5.0

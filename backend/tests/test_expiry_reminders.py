"""Daily expiry reminders (contracts + documents) — service-level tests."""

from datetime import date, timedelta
from decimal import Decimal

import pytest

from app.core.clock import salon_now, utc_now_naive
from app.models.employee import Employee
from app.models.employee_document import EmployeeDocument
from app.models.notification import Notification
from app.services.expiry_reminders_service import (
    CRITICAL_TITLE,
    ESCALATED_TITLE,
    REMINDER_TITLE,
    send_expiry_reminders,
)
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

    # The lone contract ends in 10 days -> tier 2 (urgent) title drives the digest.
    notes = db_session.query(Notification).filter(Notification.title == ESCALATED_TITLE).all()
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


# --- F-04: escalation tiers (30/15/7 days) ---------------------------------


def _contract(db_session, *, days, name="عقد", phone, status="active"):
    """Seed an employee whose contract ends in `days` salon-days from today."""
    today = salon_now().date()
    return _employee(
        db_session,
        name=name,
        phone=phone,
        contract_end=today + timedelta(days=days),
        status=status,
    )


@pytest.mark.parametrize(
    "min_days,expected_title",
    [
        (30, REMINDER_TITLE),   # top of the window
        (20, REMINDER_TITLE),   # tier 1
        (16, REMINDER_TITLE),   # just above the escalation boundary
        (15, ESCALATED_TITLE),  # exactly 15 -> tier 2
        (10, ESCALATED_TITLE),  # tier 2
        (8, ESCALATED_TITLE),   # just above the critical boundary
        (7, CRITICAL_TITLE),    # exactly 7 -> tier 3
        (5, CRITICAL_TITLE),    # tier 3
        (1, CRITICAL_TITLE),    # tier 3
        (0, CRITICAL_TITLE),    # expires today
    ],
)
def test_tier_selection_by_most_urgent_contract(db_session, min_days, expected_title):
    owner = make_user(db_session, username="tier_owner", role="owner")
    _contract(db_session, days=min_days, phone="01011110001")
    db_session.commit()

    result = send_expiry_reminders(db_session)

    assert result["contracts"] == 1
    notes = db_session.query(Notification).filter(Notification.user_id == owner.id).all()
    assert len(notes) == 1
    assert notes[0].title == expected_title


def test_most_urgent_of_many_contracts_drives_tier(db_session):
    make_user(db_session, username="multi_owner", role="owner")
    _contract(db_session, days=25, name="عقد بعيد", phone="01077770001")
    _contract(db_session, days=6, name="عقد قريب", phone="01077770002")
    _contract(db_session, days=12, name="عقد متوسط", phone="01077770003")
    db_session.commit()

    result = send_expiry_reminders(db_session)

    assert result["contracts"] == 3
    notes = db_session.query(Notification).all()
    assert len(notes) == 1
    # The 6-day contract is the most urgent -> critical tier for the whole digest.
    assert notes[0].title == CRITICAL_TITLE


def test_documents_only_keep_calm_title(db_session):
    owner = make_user(db_session, username="docs_owner", role="owner")
    employee = _employee(db_session, name="بلا عقد", phone="01022220001")
    db_session.add(
        EmployeeDocument(
            employee_id=employee.id,
            title="إقامة",
            file_url="/api/v1/employees/documents/9/download",
            expiry_date=utc_now_naive() + timedelta(days=3),
        )
    )
    db_session.commit()

    result = send_expiry_reminders(db_session)

    assert result["contracts"] == 0
    assert result["documents"] == 1
    notes = db_session.query(Notification).filter(Notification.user_id == owner.id).all()
    assert len(notes) == 1
    # Documents have no tier concept: the calm title is kept even at 3 days.
    assert notes[0].title == REMINDER_TITLE


def test_same_tier_rerun_deduped_then_tier_change_renotifies(db_session):
    owner = make_user(db_session, username="esc_owner", role="owner")
    employee = _contract(db_session, days=20, phone="01033330001")
    db_session.commit()

    first = send_expiry_reminders(db_session)
    assert first["notified"] == 1
    second = send_expiry_reminders(db_session)
    # Same tier within the 20h dedupe window -> no second notification.
    assert second["notified"] == 0

    notes = db_session.query(Notification).filter(Notification.user_id == owner.id).all()
    assert len(notes) == 1
    assert notes[0].title == REMINDER_TITLE

    # Slide the contract into the critical tier (<= 7 days).
    employee.contract_end_date = salon_now().date() + timedelta(days=5)
    db_session.commit()

    third = send_expiry_reminders(db_session)
    # A new tier means a new title, which dedupe does not suppress.
    assert third["notified"] == 1

    notes = db_session.query(Notification).filter(Notification.user_id == owner.id).all()
    assert len(notes) == 2
    assert {note.title for note in notes} == {REMINDER_TITLE, CRITICAL_TITLE}


def test_contract_line_includes_days_remaining(db_session):
    make_user(db_session, username="body_owner", role="owner")
    employee = _contract(db_session, days=5, name="عقد قريب", phone="01044440001")
    db_session.commit()

    send_expiry_reminders(db_session)

    notes = db_session.query(Notification).all()
    assert len(notes) == 1
    message = notes[0].message
    assert "عقد قريب" in message
    assert "(barber)" in message
    assert "ينتهي" in message
    assert "(بعد 5 أيام)" in message
    assert employee.contract_end_date.isoformat() in message


def test_all_manager_roles_notified_with_tier_title(db_session):
    owner = make_user(db_session, username="rc_owner", role="owner")
    admin = make_user(db_session, username="rc_admin", role="admin")
    manager = make_user(db_session, username="rc_manager", role="manager")
    make_user(db_session, username="rc_cashier", role="cashier")
    _contract(db_session, days=5, phone="01055550001")
    db_session.commit()

    result = send_expiry_reminders(db_session)

    assert result["notified"] == 3
    notes = db_session.query(Notification).all()
    assert {note.user_id for note in notes} == {owner.id, admin.id, manager.id}
    for note in notes:
        assert note.user_role in ("owner", "admin", "manager")
        assert note.is_read is False
        assert note.title == CRITICAL_TITLE


def test_window_days_excludes_far_contract(db_session):
    make_user(db_session, username="win_owner", role="owner")
    _contract(db_session, days=20, phone="01066660001")
    db_session.commit()

    result = send_expiry_reminders(db_session, window_days=7)

    # The 20-day contract falls outside a 7-day window.
    assert result == {"contracts": 0, "documents": 0, "notified": 0}
    assert db_session.query(Notification).count() == 0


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

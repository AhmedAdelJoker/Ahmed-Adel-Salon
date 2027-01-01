"""GET /employees/onboarding-summary: the recent-hire onboarding panel (F-08).

Covers the response contract, the recent-hire window, checklist aggregation
(done/pending/skipped), hire_date ordering + the 25-row cap, the view gate,
and the route-safety regression: the literal path must resolve to the summary
endpoint, not be swallowed by `GET /employees/{employee_id}`.
"""

from datetime import timedelta

from sqlalchemy import text

from app.core.clock import salon_now, salon_to_utc_naive
from app.models.employee import Employee
from app.models.onboarding import EmployeeOnboardingStep
from app.services.hr.onboarding_service import ensure_onboarding_checklist
from tests.helpers import auth_headers, make_user

SUMMARY_URL = "/api/v1/employees/onboarding-summary"


def _headers(client, db_session, username, role):
    make_user(db_session, username=username, role=role)
    return auth_headers(client, username=username)


def _hire(db_session, name, phone, *, days_ago=0, status="active", job_title="barber"):
    emp = Employee(
        full_name=name,
        phone_primary=phone,
        job_title=job_title,
        status=status,
        is_active=True,
        # Stored stamps are naive UTC, and the endpoint reports the SALON day of
        # the stamp -- so the fixture has to be written the way the API writes
        # it. Writing the salon-local timestamp straight into the column put
        # the stamp in the next UTC day, and the panel then showed a hire
        # made today as tomorrow for every run after 22:00 salon time.
        hire_date=salon_to_utc_naive(salon_now() - timedelta(days=days_ago)),
    )
    db_session.add(emp)
    db_session.commit()
    db_session.refresh(emp)
    return emp


def _seed_steps(db_session, emp, specs):
    """Direct checklist rows: (step_key, title_ar, title_en, status), in order."""
    rows = []
    for position, (key, title_ar, title_en, status) in enumerate(specs, start=1):
        row = EmployeeOnboardingStep(
            employee_id=emp.id,
            step_key=key,
            title_ar=title_ar,
            title_en=title_en,
            position=position,
            status=status,
        )
        db_session.add(row)
        rows.append(row)
    db_session.commit()
    for row in rows:
        db_session.refresh(row)
    return rows


def test_owner_gets_contract_shape(client, db_session):
    headers = _headers(client, db_session, "owner_sum", "owner")
    emp = _hire(db_session, "Hana Mostafa", "01099000001", days_ago=0)

    resp = client.get(SUMMARY_URL, headers=headers)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert isinstance(body, list)
    assert len(body) == 1

    row = body[0]
    assert set(row.keys()) == {
        "employee_id",
        "full_name",
        "hire_date",
        "steps_done",
        "steps_total",
        "pending_steps",
    }
    assert row["employee_id"] == emp.id
    assert row["full_name"] == "Hana Mostafa"
    assert row["hire_date"] == salon_now().date().isoformat()
    assert row["steps_done"] == 0
    assert row["steps_total"] == 0
    assert row["pending_steps"] == []


def test_recent_hire_window_filters_and_exclusions(client, db_session):
    headers = _headers(client, db_session, "owner_sum2", "owner")
    today = _hire(db_session, "Fresh Hire", "01099000002", days_ago=0)
    old = _hire(db_session, "Old Timer", "01099000003", days_ago=90)
    no_date = _hire(db_session, "No Date", "01099000004", days_ago=0)
    leaver = _hire(db_session, "Left Already", "01099000005", days_ago=1, status="resigned")
    # The column's server_default would silently stamp a hire date onto a None
    # on insert, so NULL is forced with a raw UPDATE — the shape a legacy row
    # or a hand-edited database actually has.
    db_session.execute(
        text("UPDATE employees SET hire_date = NULL WHERE id = :id"),
        {"id": no_date.id},
    )
    db_session.commit()
    db_session.expire(no_date)

    body = client.get(SUMMARY_URL, headers=headers).json()
    ids = [row["employee_id"] for row in body]
    assert today.id in ids
    # 90 days ago is outside the default 30-day window.
    assert old.id not in ids
    # NULL hire_date can never be "recent".
    assert no_date.id not in ids
    # Resigned (archived) people are not recent hires.
    assert leaver.id not in ids

    widened = client.get(SUMMARY_URL + "?within_days=120", headers=headers).json()
    assert old.id in [row["employee_id"] for row in widened]


def test_aggregation_counts_done_pending_and_skipped(client, db_session):
    headers = _headers(client, db_session, "owner_sum3", "owner")
    emp = _hire(db_session, "Aggregated Amir", "01099000006", days_ago=2)
    rows = _seed_steps(
        db_session,
        emp,
        [
            ("contract_signed", "نسخة العقد الموقعة", "Signed contract copy", "done"),
            ("national_id_copy", "صورة الرقم القومي", "National ID copy", "done"),
            ("health_certificate", "الشهادة الصحية", "Health certificate", "pending"),
            ("tools_kit", "استلام عدة العمل", "Tools kit received", "skipped"),
        ],
    )

    body = client.get(SUMMARY_URL, headers=headers).json()
    assert len(body) == 1
    row = body[0]
    assert row["steps_done"] == 2
    assert row["steps_total"] == 4
    # Skipped is neither done nor pending: exactly the one pending row, with
    # its bilingual titles and position.
    assert row["pending_steps"] == [
        {
            "id": rows[2].id,
            "step_key": "health_certificate",
            "position": 3,
            "title_ar": "الشهادة الصحية",
            "title_en": "Health certificate",
        }
    ]


def test_template_checklist_aggregates_in_position_order(client, db_session):
    headers = _headers(client, db_session, "owner_sum4", "owner")
    emp = _hire(db_session, "Template Tamer", "01099000007", days_ago=3)
    ensure_onboarding_checklist(db_session, emp)
    db_session.commit()
    steps = (
        db_session.query(EmployeeOnboardingStep)
        .filter(EmployeeOnboardingStep.employee_id == emp.id)
        .order_by(EmployeeOnboardingStep.position.asc())
        .all()
    )
    # Close the first two template steps; the rest stay pending.
    for step in steps[:2]:
        step.status = "done"
    db_session.commit()

    body = client.get(SUMMARY_URL, headers=headers).json()
    row = body[0]
    # Barber template = 2 common + 4 service-provider steps.
    assert row["steps_total"] == 6
    assert row["steps_done"] == 2
    assert [p["step_key"] for p in row["pending_steps"]] == [
        "health_certificate",
        "tools_kit",
        "first_shadow_shift",
        "uniform_received",
    ]
    positions = [p["position"] for p in row["pending_steps"]]
    assert positions == sorted(positions)


def test_zero_steps_employee_is_included_with_zeroes(client, db_session):
    headers = _headers(client, db_session, "owner_sum5", "owner")
    emp = _hire(db_session, "Never Opened", "01099000008", days_ago=1)

    body = client.get(SUMMARY_URL, headers=headers).json()
    assert len(body) == 1
    row = body[0]
    assert row["employee_id"] == emp.id
    assert row["steps_total"] == 0
    assert row["steps_done"] == 0
    assert row["pending_steps"] == []


def test_orders_by_hire_date_desc_and_caps_at_25(client, db_session):
    headers = _headers(client, db_session, "owner_sum6", "owner")
    hired = [
        _hire(db_session, f"Cap Hire {i:02d}", f"010990010{i:02d}", days_ago=i)
        for i in range(26)
    ]

    body = client.get(SUMMARY_URL, headers=headers).json()
    assert len(body) == 25
    ids = [row["employee_id"] for row in body]
    assert ids[0] == hired[0].id  # newest hire first
    assert hired[-1].id not in ids  # the 26th (oldest) is past the cap

    hire_dates = [row["hire_date"] for row in body]
    assert hire_dates == sorted(hire_dates, reverse=True)


def test_view_gate_allows_accountant_forbids_cashier_and_anonymous(client, db_session):
    accountant = _headers(client, db_session, "acct_sum", "accountant")
    cashier = _headers(client, db_session, "cashier_sum", "cashier")
    _hire(db_session, "Gated Hire", "01099000009", days_ago=0)

    assert client.get(SUMMARY_URL, headers=accountant).status_code == 200
    assert client.get(SUMMARY_URL, headers=cashier).status_code == 403

    # The two logins above left the cashier's session in this client's cookie
    # jar, and the staff API now accepts the session cookie as a credential.
    # Drop it so the anonymous request below is credential-less (401) instead
    # of the cashier hitting the permission gate (403). The header-authenticated
    # assertions above are unaffected: the header wins over the cookie.
    client.cookies.clear()
    assert client.get(SUMMARY_URL).status_code == 401


def test_literal_path_is_not_swallowed_by_employee_id_route(client, db_session):
    """Route-safety regression: /employees/onboarding-summary must reach the
    summary endpoint, never `GET /employees/{employee_id}` (which would answer
    422 for the non-int path segment)."""
    headers = _headers(client, db_session, "owner_sum7", "owner")
    resp = client.get(SUMMARY_URL, headers=headers)
    assert resp.status_code == 200, resp.text
    assert isinstance(resp.json(), list)

    # Query validation still belongs to this endpoint, not to {employee_id}.
    assert client.get(SUMMARY_URL + "?within_days=0", headers=headers).status_code == 422
    assert client.get(SUMMARY_URL + "?within_days=366", headers=headers).status_code == 422
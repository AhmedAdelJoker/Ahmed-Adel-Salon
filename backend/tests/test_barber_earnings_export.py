"""The barber's own earnings, as a file.

The earnings page had no export: the "تصدير" button was removed (BER-02)
because nothing behind `/exports` was scoped to the caller's own employee row.
`GET /exports/barber-earnings/{csv,excel}` is that scope — the same rows, the
same closed period window and the same commission the page reports.

What must hold for that to be true:

* the file belongs to the caller. A barber passing `barber_id` still reads
  their own rows, and a colleague's invoice never leaks into it;
* the window is closed, so `period=week` cannot sweep in a sale from last
  month (and cannot silently mean "everything so far" either);
* الحالة answers the question the barber asks — "did I receive it?" — not just
  "did the till collect it?";
* a voided invoice stays on the record, marked, and earns nothing.
"""
import csv
from datetime import timedelta
from decimal import Decimal
from itertools import count

from app.core.clock import salon_now, salon_to_utc_naive, utc_now
from app.models.customer import Customer
from app.models.employee import Employee
from app.models.invoice import Invoice
from app.models.month_closure import MonthClosure
from app.models.runtime_setting import RuntimeSetting
from app.models.user import User
from tests.helpers import auth_headers, make_user

from fastapi import status as http_status

EARNINGS_ENDPOINT = "/api/v1/exports/barber-earnings/csv"

COLUMN_INVOICE_NO = 1
COLUMN_AMOUNT = 4
COLUMN_COMMISSION = 5
COLUMN_STATUS = 6

# A unique-but-deterministic phone per fixture: the active-customer partial
# unique index would otherwise be settled by `hash()` randomization.
_phone_seq = count(1)


def _barber(db_session, username, commission_rate="15"):
    make_user(db_session, username=username, role="barber")
    user = db_session.query(User).filter(User.username == username).first()
    employee = Employee(
        full_name=f"Barber {username}",
        phone_primary=f"010{abs(hash(username)) % 10**10:010d}",
        job_title="barber",
        commission_rate=Decimal(commission_rate),
    )
    db_session.add(employee)
    db_session.commit()
    user.barber_id = employee.id
    db_session.add(user)
    db_session.commit()
    db_session.refresh(user)
    return user, employee


def _allow_barber_exports(db_session):
    """Turn the export policy off so the barber scope itself is what's tested.

    `restrictExportsToManagers` fails closed and defaults to True, which is the
    shop-owner's decision about *who may export data at all*; these tests are
    about which rows the endpoint returns. One test covers the policy itself.
    """
    db_session.add(
        RuntimeSetting(
            namespace="security_settings",
            value={"restrictExportsToManagers": False},
            version=1,
        )
    )
    db_session.commit()


def _invoice(
    db_session,
    employee,
    *,
    invoice_no,
    subtotal="100",
    days_ago=0,
    voided=False,
):
    customer = Customer(
        first_name="Earn",
        last_name="Customer",
        phone=f"011{next(_phone_seq):08d}",
    )
    db_session.add(customer)
    db_session.commit()
    # Stored stamps are naive UTC, and the window is anchored to the salon's
    # calendar day — so the fixture is written the way the till writes it.
    moment = salon_now() - timedelta(days=days_ago)
    invoice = Invoice(
        invoice_no=invoice_no,
        customer_id=customer.customer_id,
        barber_id=employee.id,
        payment_method="cash",
        subtotal_amount=Decimal(subtotal),
        total_amount=Decimal(subtotal),
        is_voided=voided,
        created_at=salon_to_utc_naive(moment),
    )
    db_session.add(invoice)
    db_session.commit()
    db_session.refresh(invoice)
    return invoice


def _rows(resp):
    """Header + data rows of the CSV body, BOM stripped."""
    assert resp.status_code == http_status.HTTP_200_OK, resp.text
    return list(csv.reader(resp.content.decode("utf-8-sig").splitlines()))


def _data_rows(resp):
    return _rows(resp)[1:]


# --------------------------------------------------------------------------
# the file belongs to the caller
# --------------------------------------------------------------------------

def test_export_contains_only_the_barbers_own_rows(client, db_session):
    _, mine = _barber(db_session, "earn_mine")
    _, theirs = _barber(db_session, "earn_theirs")
    _allow_barber_exports(db_session)
    my_invoice = _invoice(db_session, mine, invoice_no="INV-MINE-1")
    _invoice(db_session, theirs, invoice_no="INV-THEIRS-1")
    headers = auth_headers(client, "earn_mine")

    rows = _data_rows(client.get(EARNINGS_ENDPOINT, headers=headers))

    assert len(rows) == 1
    assert rows[0][COLUMN_INVOICE_NO] == my_invoice.invoice_no
    assert not any("INV-THEIRS-1" in "".join(row) for row in rows)


def test_barber_cannot_widen_the_export_to_another_barber(client, db_session):
    _, mine = _barber(db_session, "earn_self")
    _, theirs = _barber(db_session, "earn_other")
    _allow_barber_exports(db_session)
    my_invoice = _invoice(db_session, mine, invoice_no="INV-SELF-1")
    _invoice(db_session, theirs, invoice_no="INV-OTHER-1")
    headers = auth_headers(client, "earn_self")

    rows = _data_rows(
        client.get(
            EARNINGS_ENDPOINT,
            params={"barber_id": theirs.id},
            headers=headers,
        )
    )

    # The param is ignored for a barber caller: still exactly their own row.
    assert len(rows) == 1
    assert rows[0][COLUMN_INVOICE_NO] == my_invoice.invoice_no


def test_supervisor_may_export_a_named_barbers_rows(client, db_session):
    _, mine = _barber(db_session, "earn_named")
    _, theirs = _barber(db_session, "earn_unnamed")
    _allow_barber_exports(db_session)
    named = _invoice(db_session, mine, invoice_no="INV-NAMED-1")
    _invoice(db_session, theirs, invoice_no="INV-UNNAMED-1")
    make_user(db_session, username="earn_owner", role="owner")
    headers = auth_headers(client, "earn_owner")

    rows = _data_rows(
        client.get(
            EARNINGS_ENDPOINT,
            params={"barber_id": mine.id},
            headers=headers,
        )
    )

    assert [row[COLUMN_INVOICE_NO] for row in rows] == [named.invoice_no]


# --------------------------------------------------------------------------
# the window is closed
# --------------------------------------------------------------------------

def test_week_period_excludes_an_invoice_older_than_the_window(client, db_session):
    _, mine = _barber(db_session, "earn_week")
    _allow_barber_exports(db_session)
    inside = _invoice(db_session, mine, invoice_no="INV-IN-1", days_ago=2)
    _invoice(db_session, mine, invoice_no="INV-OUT-1", days_ago=30)
    headers = auth_headers(client, "earn_week")

    rows = _data_rows(
        client.get(EARNINGS_ENDPOINT, params={"period": "week"}, headers=headers)
    )

    assert [row[COLUMN_INVOICE_NO] for row in rows] == [inside.invoice_no]


def test_today_period_excludes_yesterdays_invoice(client, db_session):
    _, mine = _barber(db_session, "earn_today")
    _allow_barber_exports(db_session)
    _invoice(db_session, mine, invoice_no="INV-YESTERDAY-1", days_ago=1)
    headers = auth_headers(client, "earn_today")

    rows = _data_rows(
        client.get(EARNINGS_ENDPOINT, params={"period": "today"}, headers=headers)
    )

    assert rows == []


# --------------------------------------------------------------------------
# الحالة answers "did I receive it?"
# --------------------------------------------------------------------------

def test_status_is_settled_when_the_month_is_locked(client, db_session):
    _, mine = _barber(db_session, "earn_locked")
    invoice = _invoice(db_session, mine, invoice_no="INV-LOCKED-1")
    _allow_barber_exports(db_session)
    today = salon_now()
    db_session.add(
        MonthClosure(
            year=today.year,
            month=today.month,
            closed_at=utc_now(),
            closed_by_user_id=None,
        )
    )
    db_session.commit()
    headers = auth_headers(client, "earn_locked")

    rows = _data_rows(client.get(EARNINGS_ENDPOINT, headers=headers))

    assert len(rows) == 1
    assert rows[0][COLUMN_INVOICE_NO] == invoice.invoice_no
    assert rows[0][COLUMN_STATUS] == "مُرحَّلة للراتب"


def test_status_is_paid_when_the_month_is_open(client, db_session):
    _, mine = _barber(db_session, "earn_open")
    invoice = _invoice(db_session, mine, invoice_no="INV-OPEN-1")
    _allow_barber_exports(db_session)
    headers = auth_headers(client, "earn_open")

    rows = _data_rows(client.get(EARNINGS_ENDPOINT, headers=headers))

    assert len(rows) == 1
    assert rows[0][COLUMN_STATUS] == "مدفوع"
    assert rows[0][COLUMN_AMOUNT] == "100.0"
    assert rows[0][COLUMN_COMMISSION] == "15.0"


def test_voided_invoice_is_listed_marked_and_earns_nothing(client, db_session):
    _, mine = _barber(db_session, "earn_void")
    _allow_barber_exports(db_session)
    paid = _invoice(db_session, mine, invoice_no="INV-PAID-1")
    voided = _invoice(db_session, mine, invoice_no="INV-VOID-1", voided=True)
    headers = auth_headers(client, "earn_void")

    rows = _data_rows(client.get(EARNINGS_ENDPOINT, headers=headers))
    by_no = {row[COLUMN_INVOICE_NO]: row for row in rows}

    assert set(by_no) == {paid.invoice_no, voided.invoice_no}
    assert by_no[voided.invoice_no][COLUMN_STATUS] == "ملغاة"
    # A voided invoice is on the record but owes no commission, so this column
    # can never disagree with the summary above the button.
    assert by_no[voided.invoice_no][COLUMN_COMMISSION] == "0.0"
    assert by_no[paid.invoice_no][COLUMN_STATUS] == "مدفوع"
    assert by_no[paid.invoice_no][COLUMN_COMMISSION] == "15.0"


# --------------------------------------------------------------------------
# shape of the file, and the policy in front of it
# --------------------------------------------------------------------------

def test_export_carries_the_arabic_headers(client, db_session):
    _, mine = _barber(db_session, "earn_headers")
    _allow_barber_exports(db_session)
    _invoice(db_session, mine, invoice_no="INV-HEADER-1")
    headers = auth_headers(client, "earn_headers")

    header_row = _rows(client.get(EARNINGS_ENDPOINT, headers=headers))[0]

    assert header_row == [
        "التاريخ",
        "رقم الفاتورة",
        "العميل",
        "الخدمة",
        "المبلغ",
        "العمولة",
        "الحالة",
    ]


def test_excel_export_returns_a_workbook(client, db_session):
    _, mine = _barber(db_session, "earn_xlsx")
    _allow_barber_exports(db_session)
    _invoice(db_session, mine, invoice_no="INV-XLSX-1")
    headers = auth_headers(client, "earn_xlsx")

    resp = client.get("/api/v1/exports/barber-earnings/excel", headers=headers)

    assert resp.status_code == http_status.HTTP_200_OK, resp.text
    assert resp.content[:2] == b"PK"  # zip container: a real xlsx, not a CSV


def test_export_is_refused_while_the_policy_restricts_exports(client, db_session):
    """The export policy still applies: fail-closed, for every export."""
    _, mine = _barber(db_session, "earn_policy")
    _invoice(db_session, mine, invoice_no="INV-POLICY-1")
    headers = auth_headers(client, "earn_policy")

    # No RuntimeSetting row here: the shop's default (restricted) stands.
    resp = client.get(EARNINGS_ENDPOINT, headers=headers)

    assert resp.status_code == http_status.HTTP_403_FORBIDDEN, resp.text
    assert resp.json()["detail"] == "التصدير متاح للإدارة فقط"


def test_non_barber_may_not_name_another_barber(client, db_session):
    _, mine = _barber(db_session, "earn_cashier_target")
    _allow_barber_exports(db_session)
    _invoice(db_session, mine, invoice_no="INV-TARGET-1")
    make_user(db_session, username="earn_cashier", role="cashier")
    headers = auth_headers(client, "earn_cashier")

    resp = client.get(
        EARNINGS_ENDPOINT, params={"barber_id": mine.id}, headers=headers
    )

    assert resp.status_code == http_status.HTTP_403_FORBIDDEN, resp.text
    assert resp.json()["detail"] == "لا يمكنك تصدير أرباح حلاق آخر"
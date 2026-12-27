"""Batch archive exports: employee archive, invoice archive, customer columns.

Covers the three archive export surfaces added on top of the existing exports:

* `GET /exports/employees/archive/{excel,csv}` — resigned rows with the
  archive trail (when/why/who), gated like `/employees/excel`.
* `GET /exports/invoices/archive/{excel,csv}` — final invoices of CLOSED
  months only (month_closures + non-draft), voided rows kept and marked,
  `month_key` narrowing, and the same gate as `/invoices/excel`.
* `GET /exports/customers/archive/excel?columns=` — column selection over
  the existing positional rows; the default stays byte-identical.

Header/row assertions go through the CSV variants (text is readable there);
the Excel variants are asserted by status, content type and the xlsx zip
magic, plus openpyxl for the customer-archive column cases.
"""

import csv
from datetime import datetime
from decimal import Decimal
from io import BytesIO

from openpyxl import load_workbook

from app.core.clock import salon_now
from app.models.customer import Customer
from app.models.employee import Employee
from app.models.invoice import Invoice
from app.models.month_closure import MonthClosure
from tests.helpers import auth_headers, make_user
from tests.test_dashboard import _seed_customer

EXCEL_CONTENT_TYPE = (
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
)

EMPLOYEE_ARCHIVE_HEADERS = [
    "كود الموظف",
    "الاسم",
    "اسم المستخدم",
    "الدور",
    "الهاتف الأساسي",
    "الهاتف الإضافي",
    "المدينة",
    "المحافظة",
    "تاريخ التعيين",
    "المرتب الأساسي",
    "نسبة العمولة",
    "تاريخ الأرشفة",
    "سبب الأرشفة",
    "أرشف بواسطة",
]

INVOICE_ARCHIVE_HEADERS = [
    "رقم الفاتورة",
    "الشهر",
    "التاريخ",
    "العميل",
    "الموظف / الحلاق",
    "الإجمالي",
    "الخصم",
    "الصافي",
    "طريقة الدفع",
    "الحالة",
]

# The pre-existing CUSTOMER_ARCHIVE_COLUMNS labels, hardcoded on purpose:
# this test guards that the default output did NOT change.
CUSTOMER_ARCHIVE_HEADERS = [
    "كود العميل",
    "الاسم",
    "الهاتف",
    "هاتف إضافي",
    "البريد الإلكتروني",
    "فئة الولاء",
    "نقاط الولاء",
    "عدد الزيارات",
    "إجمالي الإنفاق",
    "تاريخ الأرشفة",
    "سبب الأرشفة",
    "حذف بواسطة",
]


def _csv_rows(resp):
    """Header + data rows of the CSV body, BOM stripped."""
    assert resp.status_code == 200, resp.text
    return list(csv.reader(resp.content.decode("utf-8-sig").splitlines()))


def _seed_owner(db_session, username):
    make_user(db_session, username=username, role="owner")
    return username


def _xlsx_headers(resp):
    assert resp.status_code == 200, resp.text
    workbook = load_workbook(BytesIO(resp.content))
    sheet = workbook.active
    return [cell.value for cell in sheet[1]], sheet


# ---------------------------------------------------------------------------
# Employee archive
# ---------------------------------------------------------------------------

def _seed_employee(
    db_session,
    *,
    name,
    phone,
    username=None,
    role="barber",
    status="active",
    archived_at=None,
    archive_reason=None,
    archived_by=None,
):
    user = None
    if username:
        user = make_user(db_session, username=username, role=role)
    employee = Employee(
        full_name=name,
        phone_primary=phone,
        job_title="barber",
        status=status,
        archived_at=archived_at,
        archive_reason=archive_reason,
        archived_by_user_id=archived_by.id if archived_by is not None else None,
        user_id=user.id if user is not None else None,
        base_salary=Decimal("3000"),
        commission_rate=Decimal("10"),
    )
    db_session.add(employee)
    db_session.commit()
    db_session.refresh(employee)
    return employee


def test_employees_archive_excel_returns_resigned_only(client, db_session):
    owner = make_user(db_session, username="emp_owner", role="owner")
    headers = auth_headers(client, username="emp_owner")
    _seed_employee(
        db_session,
        name="موظف مستقيل",
        phone="01007000001",
        username="emp_resigned",
        status="resigned",
        archived_at=datetime(2026, 1, 10, 9, 30),
        archive_reason="استقالة",
        archived_by=owner,
    )
    _seed_employee(
        db_session,
        name="موظف نشط",
        phone="01007000002",
        username="emp_active",
        status="active",
    )

    resp = client.get("/api/v1/exports/employees/archive/excel", headers=headers)
    assert resp.status_code == 200, resp.text
    assert resp.headers.get("content-type") == EXCEL_CONTENT_TYPE
    assert resp.headers.get("x-export-empty") == "0"
    # xlsx is a zip container.
    assert resp.content[:2] == b"PK"

    rows = _csv_rows(
        client.get("/api/v1/exports/employees/archive/csv", headers=headers)
    )
    header, data = rows[0], rows[1:]
    assert header == EMPLOYEE_ARCHIVE_HEADERS
    assert len(data) == 1
    names = [row[1] for row in data]
    assert "موظف مستقيل" in names
    assert "موظف نشط" not in names
    row = data[0]
    assert row[2] == "emp_resigned"
    assert row[3] == "حلاق"
    assert row[4] == "01007000001"
    assert row[9] == "3000.0"
    assert row[11] == "2026-01-10 09:30"
    assert row[12] == "استقالة"
    # archived_by shows the archiver's name (owner has no full_name → username).
    assert row[13] == "emp_owner"


def test_employees_archive_orders_by_archived_at_desc_nulls_last(client, db_session):
    headers = auth_headers(client, username=_seed_owner(db_session, "emp_order"))
    _seed_employee(
        db_session,
        name="الأقدم",
        phone="01007000003",
        status="resigned",
        archived_at=datetime(2026, 1, 5, 8, 0),
    )
    _seed_employee(
        db_session,
        name="الأحدث",
        phone="01007000004",
        status="resigned",
        archived_at=datetime(2026, 3, 1, 10, 0),
    )
    # Resigned without an archive date (hand-flipped or pre-trail): sorts last,
    # and without a login its username/role degrade to empty, not to a crash.
    _seed_employee(
        db_session,
        name="بدون تاريخ",
        phone="01007000005",
        status="resigned",
    )

    rows = _csv_rows(
        client.get("/api/v1/exports/employees/archive/csv", headers=headers)
    )
    data = rows[1:]
    assert [row[1] for row in data] == ["الأحدث", "الأقدم", "بدون تاريخ"]
    # No login account → username/role are empty, not a crash.
    assert data[0][2] == ""
    assert data[0][3] == ""
    # No archive date → empty cell, and the row sorts last.
    assert data[2][11] == ""


def test_employees_archive_q_filter(client, db_session):
    headers = auth_headers(client, username=_seed_owner(db_session, "emp_q"))
    _seed_employee(
        db_session,
        name="أحمد المستقيل",
        phone="01007000006",
        status="resigned",
        archived_at=datetime(2026, 2, 1, 8, 0),
        archive_reason="نهاية عقد",
    )
    _seed_employee(
        db_session,
        name="سعيد آخر",
        phone="01007000007",
        status="resigned",
        archived_at=datetime(2026, 1, 1, 8, 0),
        archive_reason="استقالة",
    )

    resp = client.get(
        "/api/v1/exports/employees/archive/csv",
        params={"q": "أحمد"},
        headers=headers,
    )
    rows = _csv_rows(resp)
    assert len(rows) == 2
    assert rows[1][1] == "أحمد المستقيل"

    # The archive reason is searchable too (mirrors the archive screen).
    by_reason = _csv_rows(
        client.get(
            "/api/v1/exports/employees/archive/csv",
            params={"q": "نهاية عقد"},
            headers=headers,
        )
    )
    assert len(by_reason) == 2
    assert by_reason[1][1] == "أحمد المستقيل"


def test_employees_archive_columns_param(client, db_session):
    headers = auth_headers(client, username=_seed_owner(db_session, "emp_cols"))
    _seed_employee(
        db_session,
        name="موظف للأعمدة",
        phone="01007000008",
        status="resigned",
        archived_at=datetime(2026, 4, 1, 8, 0),
    )

    # Registry order wins over request order; only the asked columns appear.
    rows = _csv_rows(
        client.get(
            "/api/v1/exports/employees/archive/csv",
            params={"columns": "archived_at,full_name"},
            headers=headers,
        )
    )
    assert rows[0] == ["الاسم", "تاريخ الأرشفة"]
    assert rows[1] == ["موظف للأعمدة", "2026-04-01 08:00"]

    # Unknown keys are ignored; the known one still applies.
    unknown = _csv_rows(
        client.get(
            "/api/v1/exports/employees/archive/csv",
            params={"columns": "id,bogus_key"},
            headers=headers,
        )
    )
    assert unknown[0] == ["كود الموظف"]

    # An empty/whitespace selection falls back to the full default set.
    empty = _csv_rows(
        client.get(
            "/api/v1/exports/employees/archive/csv",
            params={"columns": " , "},
            headers=headers,
        )
    )
    assert empty[0] == EMPLOYEE_ARCHIVE_HEADERS


def test_employees_archive_requires_auth(client, db_session):
    resp = client.get("/api/v1/exports/employees/archive/excel")
    assert resp.status_code == 401


def test_employees_archive_cashier_forbidden(client, db_session):
    make_user(db_session, username="emp_cashier", role="cashier")
    headers = auth_headers(client, username="emp_cashier")
    resp = client.get("/api/v1/exports/employees/archive/excel", headers=headers)
    assert resp.status_code == 403


# ---------------------------------------------------------------------------
# Invoice archive
# ---------------------------------------------------------------------------

def _month_parts(offset: int) -> tuple[int, int]:
    now = salon_now()
    total = now.year * 12 + (now.month - 1) + offset
    year, month_index = divmod(total, 12)
    return year, month_index + 1


def _month_key(offset: int) -> str:
    year, month = _month_parts(offset)
    return f"{year:04d}-{month:02d}"


def _seed_invoice(
    db_session,
    customer_id,
    total,
    invoice_no,
    offset,
    is_draft=False,
    is_voided=False,
):
    year, month = _month_parts(offset)
    invoice = Invoice(
        invoice_no=invoice_no,
        customer_id=customer_id,
        payment_method="cash",
        subtotal_amount=Decimal(str(total)),
        total_amount=Decimal(str(total)),
        is_draft=is_draft,
        is_voided=is_voided,
        created_at=datetime(year, month, 15, 12),
    )
    db_session.add(invoice)
    db_session.commit()
    db_session.refresh(invoice)
    return invoice


def _close_month(db_session, offset):
    year, month = _month_parts(offset)
    closure = MonthClosure(
        year=year,
        month=month,
        closed_at=datetime(year, month, 28, 23, 0),
        invoice_count=0,
        total_amount=Decimal("0"),
    )
    db_session.add(closure)
    db_session.commit()
    return closure


def test_invoices_archive_excel_scope_voided_and_drafts(client, db_session):
    make_user(db_session, username="inv_admin", role="admin")
    headers = auth_headers(client, username="inv_admin")
    customer = _seed_customer(db_session, first_name="عميل", phone="01008000001")

    _seed_invoice(db_session, customer.customer_id, 300, "INV-EX-A1", -2)
    _seed_invoice(db_session, customer.customer_id, 100, "INV-EX-A2", -2, is_voided=True)
    _seed_invoice(db_session, customer.customer_id, 999, "INV-EX-DRAFT", -2, is_draft=True)
    _seed_invoice(db_session, customer.customer_id, 500, "INV-EX-B1", -3)

    # Only month A is locked → the archive holds A's final invoices: the void
    # one included (marked), the draft excluded, and the open month B excluded.
    _close_month(db_session, -2)

    resp = client.get("/api/v1/exports/invoices/archive/excel", headers=headers)
    assert resp.status_code == 200, resp.text
    assert resp.headers.get("content-type") == EXCEL_CONTENT_TYPE
    assert resp.headers.get("x-export-empty") == "0"
    assert resp.content[:2] == b"PK"

    rows = _csv_rows(
        client.get("/api/v1/exports/invoices/archive/csv", headers=headers)
    )
    header, data = rows[0], rows[1:]
    assert header == INVOICE_ARCHIVE_HEADERS
    invoice_nos = {row[0] for row in data}
    assert invoice_nos == {"INV-EX-A1", "INV-EX-A2"}

    final_row = next(row for row in data if row[0] == "INV-EX-A1")
    voided_row = next(row for row in data if row[0] == "INV-EX-A2")
    assert final_row[1] == _month_key(-2)
    assert final_row[3] == "عميل Test"
    assert final_row[5] == "300.0"
    assert final_row[8] == "cash"
    assert final_row[9] == "نهائية"
    assert voided_row[9] == "ملغاة"


def test_invoices_archive_month_key_filter(client, db_session):
    make_user(db_session, username="inv_month", role="admin")
    headers = auth_headers(client, username="inv_month")
    customer = _seed_customer(db_session, first_name="عميل", phone="01008000002")

    _seed_invoice(db_session, customer.customer_id, 300, "INV-EX-M-A", -2)
    _seed_invoice(db_session, customer.customer_id, 500, "INV-EX-M-B", -3)
    _close_month(db_session, -2)
    _close_month(db_session, -3)

    only_a = _csv_rows(
        client.get(
            "/api/v1/exports/invoices/archive/csv",
            params={"month_key": _month_key(-2)},
            headers=headers,
        )
    )
    assert [row[0] for row in only_a[1:]] == ["INV-EX-M-A"]

    only_b = _csv_rows(
        client.get(
            "/api/v1/exports/invoices/archive/csv",
            params={"month_key": _month_key(-3)},
            headers=headers,
        )
    )
    assert [row[0] for row in only_b[1:]] == ["INV-EX-M-B"]

    # The Excel twin honors the same filter and carries the month in the name.
    excel = client.get(
        "/api/v1/exports/invoices/archive/excel",
        params={"month_key": _month_key(-2)},
        headers=headers,
    )
    assert excel.status_code == 200, excel.text
    assert f"invoices_archive_{_month_key(-2)}" in excel.headers.get("content-disposition", "")


def test_invoices_archive_rejects_malformed_month_key(client, db_session):
    make_user(db_session, username="inv_bad", role="admin")
    headers = auth_headers(client, username="inv_bad")
    for bad in ("not-a-month", "2026-13", "2026", "2026-1-1"):
        resp = client.get(
            "/api/v1/exports/invoices/archive/excel",
            params={"month_key": bad},
            headers=headers,
        )
        assert resp.status_code == 422, (bad, resp.text)


def test_invoices_archive_empty_without_closed_months(client, db_session):
    make_user(db_session, username="inv_empty", role="admin")
    headers = auth_headers(client, username="inv_empty")
    customer = _seed_customer(db_session, first_name="عميل", phone="01008000003")
    _seed_invoice(db_session, customer.customer_id, 300, "INV-EX-OPEN", -2)

    # Nothing closed → the archive is empty, not the whole ledger.
    resp = client.get("/api/v1/exports/invoices/archive/excel", headers=headers)
    assert resp.status_code == 200, resp.text
    assert resp.headers.get("x-export-empty") == "1"
    rows = _csv_rows(
        client.get("/api/v1/exports/invoices/archive/csv", headers=headers)
    )
    assert rows == [INVOICE_ARCHIVE_HEADERS]

    # An explicit month_key for an unclosed month is equally empty.
    scoped = client.get(
        "/api/v1/exports/invoices/archive/csv",
        params={"month_key": _month_key(-2)},
        headers=headers,
    )
    assert scoped.status_code == 200, scoped.text
    assert _csv_rows(scoped) == [INVOICE_ARCHIVE_HEADERS]


def test_invoices_archive_q_filter_and_columns(client, db_session):
    make_user(db_session, username="inv_q", role="admin")
    headers = auth_headers(client, username="inv_q")
    customer = _seed_customer(db_session, first_name="مريم", phone="01008000004")
    _seed_invoice(db_session, customer.customer_id, 300, "INV-EX-Q-1", -2)
    _seed_invoice(db_session, customer.customer_id, 500, "INV-EX-Q-2", -2)
    _close_month(db_session, -2)

    rows = _csv_rows(
        client.get(
            "/api/v1/exports/invoices/archive/csv",
            params={"q": "INV-EX-Q-1"},
            headers=headers,
        )
    )
    assert [row[0] for row in rows[1:]] == ["INV-EX-Q-1"]

    subset = _csv_rows(
        client.get(
            "/api/v1/exports/invoices/archive/csv",
            params={"columns": "invoice_no,status"},
            headers=headers,
        )
    )
    assert subset[0] == ["رقم الفاتورة", "الحالة"]
    assert {row[1] for row in subset[1:]} == {"نهائية"}


def test_invoices_archive_requires_auth(client, db_session):
    resp = client.get("/api/v1/exports/invoices/archive/excel")
    assert resp.status_code == 401


def test_invoices_archive_cashier_blocked_by_export_policy(client, db_session):
    # The role gate admits cashiers (same as /invoices/excel), but the
    # restrict-exports-to-managers policy — fail-closed by default — refuses.
    make_user(db_session, username="inv_cashier", role="cashier")
    headers = auth_headers(client, username="inv_cashier")
    resp = client.get("/api/v1/exports/invoices/archive/excel", headers=headers)
    assert resp.status_code == 403


# ---------------------------------------------------------------------------
# Customer archive — columns param
# ---------------------------------------------------------------------------

def _seed_archived_customer(db_session, *, first, phone):
    customer = Customer(
        first_name=first,
        last_name="مؤرشف",
        phone=phone,
        is_deleted=True,
        deleted_at=datetime(2026, 1, 1, 10, 0),
        archive_reason="تجربة",
    )
    db_session.add(customer)
    db_session.commit()
    db_session.refresh(customer)
    return customer


def test_customer_archive_default_columns_unchanged(client, db_session):
    make_user(db_session, username="cust_owner", role="owner")
    headers = auth_headers(client, username="cust_owner")
    customer = _seed_archived_customer(
        db_session, first="قديمة", phone="01009000001"
    )

    resp = client.get("/api/v1/exports/customers/archive/excel", headers=headers)
    assert resp.status_code == 200, resp.text
    headers_row, sheet = _xlsx_headers(resp)
    assert headers_row == CUSTOMER_ARCHIVE_HEADERS
    assert len(headers_row) == 12

    data_rows = list(sheet.iter_rows(min_row=2, values_only=True))
    assert len(data_rows) == 1
    row = data_rows[0]
    assert row[0] == customer.customer_id
    assert row[1] == "قديمة مؤرشف"
    assert row[9] == "2026-01-01 10:00"
    assert row[10] == "تجربة"


def test_customer_archive_columns_subset(client, db_session):
    make_user(db_session, username="cust_cols", role="owner")
    headers = auth_headers(client, username="cust_cols")
    customer = _seed_archived_customer(
        db_session, first="مختارة", phone="01009000002"
    )

    resp = client.get(
        "/api/v1/exports/customers/archive/excel",
        params={"columns": "id,name"},
        headers=headers,
    )
    headers_row, sheet = _xlsx_headers(resp)
    assert headers_row == ["كود العميل", "الاسم"]

    data_rows = list(sheet.iter_rows(min_row=2, values_only=True))
    assert data_rows == [(customer.customer_id, "مختارة مؤرشف")]


def test_customer_archive_columns_unknown_and_empty_fall_back(client, db_session):
    make_user(db_session, username="cust_fallback", role="owner")
    headers = auth_headers(client, username="cust_fallback")
    _seed_archived_customer(db_session, first="احتياطي", phone="01009000003")

    unknown = client.get(
        "/api/v1/exports/customers/archive/excel",
        params={"columns": "id,bogus_key"},
        headers=headers,
    )
    headers_row, _ = _xlsx_headers(unknown)
    assert headers_row == ["كود العميل"]

    empty = client.get(
        "/api/v1/exports/customers/archive/excel",
        params={"columns": " , "},
        headers=headers,
    )
    headers_row, _ = _xlsx_headers(empty)
    assert headers_row == CUSTOMER_ARCHIVE_HEADERS

from __future__ import annotations

import csv
import zipfile
from collections import defaultdict
from html import escape as _html_escape
from datetime import date, datetime, timedelta
from decimal import Decimal, ROUND_HALF_UP
from io import BytesIO, StringIO
from pathlib import Path

import arabic_reshaper
from bidi.algorithm import get_display
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from fastapi.responses import FileResponse, StreamingResponse
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas
from sqlalchemy import case, func, or_
from sqlalchemy.orm import Session, joinedload

from app.api.deps import (
    ensure_page_access,
    require_any_staff,
    require_cashier_manager_owner,
    require_owner,
    require_owner_manager_or_accountant,
)
from app.api.v1.endpoints.invoices import _ensure_invoice_pdf_path, _month_bounds
from app.api.v1.endpoints._inventory_common import _unit_cost_of, business_day_window
from app.services.inventory_service import stock_balances
from app.db.session import SessionLocal, get_db
from app.models.appointment import Appointment
from app.models.business_settings import BusinessSettings
from app.models.customer import Customer
from app.models.employee import Employee
from app.models.expense import Expense
from app.models.invoice import Invoice
from app.models.invoice_item import InvoiceItem
from app.models.month_closure import MonthClosure
from app.models.payroll_record import PayrollRecord
from app.models.product import Product
from app.models.inventory_log import InventoryLog
from app.models.service import Service
from app.models.user import User
from app.services.activity_service import log_activity
from app.utils.arabic_pdf import fix_arabic, ensure_pdf_font
from app.core.clock import salon_day_bounds_utc, salon_now, utc_to_salon_naive
from app.core.rate_limit import CUSTOMERS_EXPORT_LIMIT, EXPORTS_FILE_LIMIT
from app.services.financial_summary import (
    ARCHIVE_SORT_COLUMNS,
    EXPENSE_MOVED,
    expense_scope,
    invoice_scope,
)

router = APIRouter(prefix="/exports", tags=["Exports"])


def _enforce_export_permission(db, current_user: User):
    """Check restrictExportsToManagers setting (DB-backed policies).

    Fail-CLOSED: if the policy cannot be read (no db, settings error), the
    export is refused for non-manager roles instead of silently allowed.
    The previous fail-open except-pass meant a transient settings read
    failure quietly widened export access to cashier/barber roles.
    """
    try:
        from app.services.runtime_settings_service import get_security_settings

        sec = get_security_settings(db) if db is not None else {}
        restricted = sec.get("restrictExportsToManagers", True)
    except HTTPException:
        raise
    except Exception:
        # Policy unreadable: default to restricted (the schema default).
        restricted = True
    if restricted and current_user.role not in ("owner", "admin", "manager", "accountant"):
        raise HTTPException(status_code=403, detail="التصدير متاح للإدارة فقط")


# A single report request must not be able to hold a month's whole ledger in
# memory and in one HTTP response. Above this the client gets an explicit 422
# asking for a shorter window instead of a truncated file that looks complete.
FINANCIAL_EXPORT_MAX_ROWS = 20000


def _guard_export_size(rows, label: str) -> None:
    if len(rows) > FINANCIAL_EXPORT_MAX_ROWS:
        raise HTTPException(
            status_code=422,
            detail=(
                f"{label}: عدد الصفوف ({len(rows)}) يتجاوز الحد الأقصى "
                f"({FINANCIAL_EXPORT_MAX_ROWS}). قصّر النطاق ثم أعد التصدير."
            ),
        )


EXCEL_MEDIA_TYPE = (
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
)
CSV_MEDIA_TYPE = "text/csv; charset=utf-8"
PDF_MEDIA_TYPE = "application/pdf"


def _safe_float(value) -> float:
    if value is None:
        return 0.0
    if isinstance(value, Decimal):
        return float(value)
    try:
        return float(value)
    except (TypeError, ValueError):
        return 0.0


def _clean_text(value) -> str:
    if value is None:
        return ""
    return str(value).strip()


def _optional_text(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = str(value).strip()
    return cleaned or None


def _spreadsheet_safe(value):
    if isinstance(value, str) and value.startswith(("=", "+", "-", "@", "\t", "\r")):
        return "'" + value
    return value


def _parse_optional_date(value: str | None) -> date | None:
    cleaned = _optional_text(value)
    if not cleaned:
        return None
    try:
        return date.fromisoformat(cleaned)
    except ValueError:
        raise HTTPException(status_code=400, detail="صيغة التاريخ يجب أن تكون YYYY-MM-DD")


def _parse_optional_int(value: str | int | None) -> int | None:
    if value is None:
        return None
    cleaned = _optional_text(value) if isinstance(value, str) else value
    if cleaned in (None, ""):
        return None
    try:
        return int(cleaned)
    except (TypeError, ValueError):
        return None


def _matches_term(term: str | None, *values) -> bool:
    if not term:
        return True
    lowered = term.lower()
    return any(lowered in _clean_text(value).lower() for value in values)


def _build_filename(base_name: str, extension: str, suffix: str | None = None) -> str:
    effective_suffix = suffix or salon_now().date().isoformat()
    return f"{base_name}_{effective_suffix}.{extension}"


def _build_payroll_suffix(month: str | None, year: str | None) -> str | None:
    normalized_month = _optional_text(month)
    normalized_year = _optional_text(year)
    if normalized_year and normalized_month:
        return f"{normalized_year}-{normalized_month.zfill(2)}"
    return normalized_year or normalized_month or None


def _make_streaming_response(
    payload: BytesIO,
    *,
    media_type: str,
    filename: str,
    is_empty: bool = False,
) -> Response:
    payload.seek(0)
    content = payload.getvalue()
    headers = {
        "Content-Disposition": f'attachment; filename="{filename}"',
        "X-Export-Empty": "1" if is_empty else "0",
    }
    return Response(content=content, media_type=media_type, headers=headers)


def _excel_buffer(
    *,
    sheet_name: str,
    columns: list[str],
    rows: list[list],
    metadata: dict[str, str] | None = None,
) -> BytesIO:
    """Workbook bytes without the HTTP envelope — bundle exports zip these."""
    workbook = Workbook()
    worksheet = workbook.active
    worksheet.title = sheet_name[:31]
    worksheet.sheet_view.rightToLeft = True
    worksheet.freeze_panes = "A2"

    header_fill = PatternFill("solid", fgColor="0EA5E9")
    header_font = Font(bold=True, color="FFFFFF")
    right_align = Alignment(horizontal="right", vertical="center")

    worksheet.append(columns)
    for index, header in enumerate(columns, start=1):
        cell = worksheet.cell(row=1, column=index)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = right_align

    for row in rows:
        worksheet.append([_spreadsheet_safe(value) for value in row])

    for row in worksheet.iter_rows(min_row=2):
        for cell in row:
            cell.alignment = right_align
            if isinstance(cell.value, float):
                cell.number_format = "#,##0.00"

    # Filter arrows on the header: the file is meant to be reviewed and
    # re-sliced in Excel, not just read once.
    if rows:
        worksheet.auto_filter.ref = worksheet.dimensions

    for column_cells in worksheet.columns:
        max_length = 0
        column_letter = column_cells[0].column_letter
        for cell in column_cells:
            value = "" if cell.value is None else str(cell.value)
            max_length = max(max_length, len(value))
        worksheet.column_dimensions[column_letter].width = min(max(max_length + 3, 14), 34)

    if metadata:
        info = workbook.create_sheet("بيانات التصدير")
        info.sheet_view.rightToLeft = True
        info.append(["البند", "القيمة"])
        for cell in info[1]:
            cell.fill = header_fill
            cell.font = header_font
            cell.alignment = right_align
        for key, value in metadata.items():
            info.append([key, value])
        info.column_dimensions["A"].width = 22
        info.column_dimensions["B"].width = 48
        for row in info.iter_rows(min_row=2):
            for cell in row:
                cell.alignment = right_align

    output = BytesIO()
    workbook.save(output)
    output.seek(0)
    return output


def _make_excel_response(
    *,
    sheet_name: str,
    columns: list[str],
    rows: list[list],
    base_name: str,
    suffix: str | None = None,
    metadata: dict[str, str] | None = None,
) -> StreamingResponse:
    return _make_streaming_response(
        _excel_buffer(sheet_name=sheet_name, columns=columns, rows=rows, metadata=metadata),
        media_type=EXCEL_MEDIA_TYPE,
        filename=_build_filename(base_name, "xlsx", suffix),
        is_empty=not rows,
    )


def _make_csv_response(
    *,
    columns: list[str],
    rows: list[list],
    base_name: str,
    suffix: str | None = None,
) -> StreamingResponse:
    output = StringIO(newline="")
    output.write("\ufeff")
    writer = csv.writer(output)
    writer.writerow(columns)
    writer.writerows([_spreadsheet_safe(value) for value in row] for row in rows)
    buffer = BytesIO(output.getvalue().encode("utf-8"))
    return _make_streaming_response(
        buffer,
        media_type=CSV_MEDIA_TYPE,
        filename=_build_filename(base_name, "csv", suffix),
        is_empty=not rows,
    )


def _build_table_pdf(
    *,
    title: str,
    subtitle: str,
    columns: list[str],
    rows: list[list],
) -> BytesIO:
    font_name = ensure_pdf_font()
    output = BytesIO()
    page_width, page_height = A4
    pdf = canvas.Canvas(output, pagesize=A4)

    def draw_page_header(current_y: float) -> float:
        pdf.setFont(font_name, 16)
        pdf.drawRightString(page_width - 18 * mm, current_y, fix_arabic(title))
        current_y -= 8 * mm
        pdf.setFont(font_name, 10)
        pdf.drawRightString(page_width - 18 * mm, current_y, fix_arabic(subtitle))
        current_y -= 10 * mm
        return current_y

    # Positions are derived from the page width, so a statement can carry any
    # number of columns instead of silently dropping everything after the fifth.
    left, right = 15 * mm, 195 * mm
    column_count = max(len(columns), 1)
    step = (right - left) / column_count
    x_positions = [right - index * step for index in range(column_count)]
    # Arabic at 9pt averages a little over 2mm per glyph; keep values inside
    # their own column instead of overprinting the neighbour.
    max_chars = max(6, int(step / mm / 2.1))

    def draw_header(current_y: float) -> float:
        pdf.setFont(font_name, 10)
        for label, x_pos in zip(columns, x_positions):
            pdf.drawRightString(x_pos, current_y, fix_arabic(str(label)[:max_chars]))
        current_y -= 4 * mm
        pdf.line(15 * mm, current_y, 195 * mm, current_y)
        return current_y - 7 * mm

    y = draw_page_header(page_height - 20 * mm)
    y = draw_header(y)

    if not rows:
        pdf.setFont(font_name, 11)
        pdf.drawRightString(page_width - 18 * mm, y, fix_arabic("لا توجد بيانات مطابقة للفلاتر"))
    else:
        pdf.setFont(font_name, 9)
        for row in rows:
            if y < 25 * mm:
                pdf.showPage()
                y = draw_page_header(page_height - 20 * mm)
                y = draw_header(y)
                pdf.setFont(font_name, 9)

            values = ["" if value is None else str(value) for value in row]
            for value, x_pos in zip(values, x_positions):
                pdf.drawRightString(x_pos, y, fix_arabic(value[:max_chars]))
            y -= 6 * mm

    pdf.save()
    output.seek(0)
    return output


def _build_note_pdf(*, title: str, note: str) -> BytesIO:
    return _build_table_pdf(
        title=title,
        subtitle=salon_now().strftime("%Y-%m-%d %H:%M"),
        columns=["ملاحظة"],
        rows=[[note]],
    )


def _role_label(role: str | None) -> str:
    mapping = {
        "owner": "مالك",
        "manager": "مدير",
        "cashier": "كاشير",
        "barber": "حلاق",
    }
    return mapping.get(_clean_text(role).lower(), _clean_text(role))


def _active_label(is_active: bool | None) -> str:
    return "نشط" if bool(is_active) else "موقوف"


def _invoice_status_label(invoice: Invoice) -> str:
    if not invoice.appointment:
        return "صادرة"
    appointment_status = _clean_text(getattr(invoice.appointment, "status", ""))
    if appointment_status == "completed":
        return "مكتملة"
    if appointment_status == "confirmed":
        return "مؤكدة"
    if appointment_status == "pending":
        return "معلقة"
    if appointment_status == "cancelled":
        return "ملغية"
    return "صادرة"


def _invoice_customer_name(invoice: Invoice) -> str:
    """Name the invoice was issued under, not the customer's current name."""
    snapshot = _clean_text(getattr(invoice, "customer_name_snapshot", ""))
    if snapshot:
        return snapshot
    if invoice.customer:
        return f"{invoice.customer.first_name} {invoice.customer.last_name}".strip()
    return ""



def _query_employees(
    db: Session,
    *,
    search: str | None,
    q: str | None,
    status: str | None,
) -> list[User]:
    term = _optional_text(search) or _optional_text(q)
    status_filter = _optional_text(status)
    users = (
        db.query(User)
        .options(joinedload(User.employee))
        .order_by(User.id.desc())
        .all()
    )
    result = []
    for user in users:
        if not _matches_term(term, user.username, user.full_name, user.email, user.role):
            continue
        if status_filter == "active" and not user.is_active:
            continue
        if status_filter == "inactive" and user.is_active:
            continue
        result.append(user)
    return result


def _employee_rows(users: list[User]) -> list[list]:
    rows = []
    for user in users:
        emp = user.employee
        rows.append([
            user.id,
            _clean_text(user.full_name) or _clean_text(user.username),
            _role_label(user.role),
            _clean_text(getattr(emp, "phone_primary", "")),
            _clean_text(getattr(emp, "phone_secondary", "")),
            _clean_text(getattr(emp, "governorate", "")),
            _clean_text(getattr(emp, "city", "")),
            _clean_text(getattr(emp, "detailed_address", "")),
            _active_label(user.is_active),
            _safe_float(getattr(emp, "base_salary", 0)),
            _safe_float(getattr(emp, "commission_rate", 0)),
            utc_to_salon_naive(getattr(emp, "hire_date", user.created_at)).strftime("%Y-%m-%d") if getattr(emp, "hire_date", user.created_at) else "",
        ])
    return rows


def _query_customers(
    db: Session,
    *,
    search: str | None,
    q: str | None,
    start_date: date | None,
    end_date: date | None,
    status: str | None,
    segment: str | None,
) -> list[list]:
    term = _optional_text(search) or _optional_text(q)
    status_filter = _optional_text(status)
    segment_filter = _optional_text(segment)
    customers = (
        db.query(Customer)
        .filter(Customer.is_deleted == False)
        .order_by(Customer.customer_id.desc())
        .all()
    )

    visit_stats = {
        row[0]: {"visits": row[1], "last_visit": row[2]}
        for row in (
            db.query(
                Appointment.customer_id,
                func.count(Appointment.id),
                func.max(Appointment.appointment_date),
            )
            .group_by(Appointment.customer_id)
            .all()
        )
    }
    spend_stats = {
        row[0]: _safe_float(row[1])
        for row in (
            db.query(Invoice.customer_id, func.sum(Invoice.total_amount))
            .group_by(Invoice.customer_id)
            .all()
        )
    }

    rows = []
    for customer in customers:
        if start_date and customer.created_at and customer.created_at.date() < start_date:
            continue
        if end_date and customer.created_at and customer.created_at.date() > end_date:
            continue
        if not _matches_term(
            term,
            customer.first_name,
            customer.last_name,
            customer.phone,
            customer.email,
        ):
            continue

        # Segment follows the same visits_count thresholds the customers
        # page filters by (vip > 10, regular 2–10, new <= 1).
        visits_count = int(customer.visits_count or 0)
        if segment_filter == "vip" and visits_count <= 10:
            continue
        if segment_filter == "regular" and not 2 <= visits_count <= 10:
            continue
        if segment_filter == "new" and visits_count > 1:
            continue

        stats = visit_stats.get(customer.customer_id, {"visits": 0, "last_visit": None})
        visits = int(stats["visits"] or 0)
        total_spend = spend_stats.get(customer.customer_id, 0.0)
        customer_status = "نشط" if visits > 0 or total_spend > 0 else "جديد"

        if status_filter == "active" and customer_status != "نشط":
            continue
        if status_filter == "new" and customer_status != "جديد":
            continue

        rows.append([
            customer.customer_id,
            f"{customer.first_name} {customer.last_name}".strip(),
            _clean_text(customer.phone),
            visits,
            stats["last_visit"].isoformat() if stats["last_visit"] else "",
            total_spend,
            customer_status,
        ])

    return rows


def _query_archived_customers(db: Session, *, q: str | None) -> list[list]:
    """Archived (soft-deleted) customers for the archive export.

    Deliberately separate from `_query_customers`, which hard-filters
    `is_deleted == False`: pointing the archive's export button at the active
    export silently produced a file of active customers.
    """
    term = _optional_text(q)
    customers = (
        db.query(Customer)
        .options(joinedload(Customer.deleted_by))
        .filter(Customer.is_deleted == True)
        .order_by(Customer.deleted_at.desc().nullslast())
        .all()
    )

    rows = []
    for customer in customers:
        if not _matches_term(
            term,
            customer.first_name,
            customer.last_name,
            customer.phone,
            customer.second_phone,
            customer.email,
        ):
            continue

        deleted_by = ""
        if customer.deleted_by is not None:
            deleted_by = (
                _clean_text(getattr(customer.deleted_by, "full_name", None))
                or _clean_text(customer.deleted_by.username)
            )

        rows.append([
            customer.customer_id,
            f"{customer.first_name} {customer.last_name}".strip(),
            _clean_text(customer.phone),
            _clean_text(customer.second_phone),
            _clean_text(customer.email),
            _clean_text(customer.current_tier),
            _safe_float(customer.loyalty_points),
            int(customer.visits_count or 0),
            _safe_float(customer.lifetime_spend),
            customer.deleted_at.strftime("%Y-%m-%d %H:%M") if customer.deleted_at else "",
            _clean_text(customer.archive_reason),
            deleted_by,
        ])
    return rows


def _query_invoices(
    db: Session,
    *,
    search: str | None,
    q: str | None,
    payment_method: str | None,
    status: str | None,
    start_date: date | None,
    end_date: date | None,
) -> list[Invoice]:
    term = _optional_text(search) or _optional_text(q)
    payment_filter = _optional_text(payment_method)
    status_filter = _optional_text(status)

    invoices = (
        db.query(Invoice)
        .options(
            joinedload(Invoice.customer),
            joinedload(Invoice.barber),
            joinedload(Invoice.appointment),
            joinedload(Invoice.created_by_user),
            joinedload(Invoice.items),
        )
        .order_by(Invoice.id.desc())
        .all()
    )

    result = []
    for invoice in invoices:
        created_date = invoice.created_at.date() if invoice.created_at else None
        if start_date and created_date and created_date < start_date:
            continue
        if end_date and created_date and created_date > end_date:
            continue
        if payment_filter and _clean_text(invoice.payment_method).lower() != payment_filter.lower():
            continue

        invoice_status = _invoice_status_label(invoice)
        if status_filter and status_filter.lower() not in invoice_status.lower():
            raw_status = _clean_text(getattr(invoice.appointment, "status", "")).lower()
            if raw_status != status_filter.lower():
                continue

        customer_name = _invoice_customer_name(invoice)
        employee_name = (
            _clean_text(getattr(invoice.barber, "display_name", ""))
            or _clean_text(getattr(invoice.created_by_user, "full_name", ""))
            or _clean_text(getattr(invoice.created_by_user, "username", ""))
        )
        if not _matches_term(
            term,
            invoice.invoice_no,
            customer_name,
            employee_name,
            invoice.payment_method,
            invoice_status,
        ):
            continue
        result.append(invoice)
    return result


def _invoice_rows(invoices: list[Invoice]) -> list[list]:
    rows = []
    for invoice in invoices:
        customer_name = _invoice_customer_name(invoice)
        employee_name = (
            _clean_text(getattr(invoice.barber, "display_name", ""))
            or _clean_text(getattr(invoice.created_by_user, "full_name", ""))
            or _clean_text(getattr(invoice.created_by_user, "username", ""))
        )
        total_amount = _safe_float(invoice.total_amount)
        rows.append([
            _clean_text(invoice.invoice_no),
            invoice.created_at.strftime("%Y-%m-%d %H:%M") if invoice.created_at else "",
            customer_name,
            employee_name,
            total_amount,
            _safe_float(invoice.discount_amount),
            _safe_float(invoice.total_amount),
            _clean_text(invoice.payment_method),
            _invoice_status_label(invoice),
        ])
    return rows


def _query_services(
    db: Session, *, search: str | None, q: str | None, status: str | None
) -> list[Service]:
    term = _optional_text(search) or _optional_text(q)
    status_filter = _optional_text(status)
    services = db.query(Service).order_by(Service.id.desc()).all()
    result = []
    for service in services:
        if not _matches_term(term, service.name, service.price):
            continue
        if status_filter == "active" and not service.is_active:
            continue
        if status_filter == "inactive" and service.is_active:
            continue
        result.append(service)
    return result


def _service_rows(services: list[Service]) -> list[list]:
    return [
        [
            _clean_text(service.name),
            _clean_text(service.category),
            _safe_float(service.price),
            service.duration_minutes or 0,
            _active_label(service.is_active),
        ]
        for service in services
    ]


def _query_products(
    db: Session,
    *,
    search: str | None,
    q: str | None,
    status: str | None,
    is_archived: str | None = None,
    category: str | None = None,
    low_stock: str | None = None,
) -> list[Product]:
    """
    The products behind the inventory screen, filtered the way it filters them.

    The screen shows one tab at a time -- the active rows, or the archived
    ones -- and searches by name, SKU, category or company. The export used to
    match only name/SKU/unit and ignore the tab entirely, so exporting from
    the active tab handed the owner a file that also contained everything that
    had been archived, and a category search exported the whole catalogue.

    ``category`` and ``low_stock`` mirror the screen's own filters: the export
    used to ignore them, so the file held more rows than the table above it.
    """
    term = _optional_text(search) or _optional_text(q)
    status_filter = _optional_text(status)
    archived_filter = _optional_text(is_archived)
    category_filter = _optional_text(category)
    low_stock_filter = _optional_text(low_stock)
    products = db.query(Product).order_by(Product.id.desc()).all()
    result = []
    for product in products:
        if not _matches_term(
            term,
            product.name,
            product.sku,
            product.category,
            product.company_name,
        ):
            continue
        if status_filter == "active" and not product.is_active:
            continue
        if status_filter == "inactive" and product.is_active:
            continue
        if archived_filter in {"true", "1", "yes"} and not product.is_archived:
            continue
        if archived_filter in {"false", "0", "no"} and product.is_archived:
            continue
        if category_filter and category_filter not in {"all", "全部"}:
            if (product.category or "").strip().lower() != category_filter.strip().lower():
                continue
        if low_stock_filter in {"true", "1", "yes"}:
            # The screen's own definition: at or below the alert threshold.
            threshold = float(product.min_quantity_alert or 0)
            if float(product.quantity or 0) > threshold:
                continue
        result.append(product)
    if len(result) > 50000:
        raise HTTPException(
            status_code=422,
            detail=(
                f"عدد الصفوف ({len(result)}) يتجاوز الحد الأقصى (50000). "
                "قصّر النطاق (بحث/تصنيف/تبويب) ثم أعد التصدير."
            ),
        )
    return result


def _product_rows(products: list[Product]) -> list[list]:
    return [
        [
            _clean_text(product.name),
            _clean_text(product.sku),
            _safe_float(product.quantity),
            _safe_float(product.cost_price),
            _safe_float(product.sell_price) if product.sell_price is not None else "",
            _active_label(product.is_active),
        ]
        for product in products
    ]


def _query_bookings(
    db: Session,
    *,
    search: str | None,
    q: str | None,
    status: str | None,
    start_date: date | None,
    end_date: date | None,
) -> list[Appointment]:
    term = _optional_text(search) or _optional_text(q)
    status_filter = _optional_text(status)
    bookings = (
        db.query(Appointment)
        .options(
            joinedload(Appointment.customer),
            joinedload(Appointment.barber),
            joinedload(Appointment.services),
        )
        .order_by(Appointment.id.desc())
        .all()
    )
    result = []
    for booking in bookings:
        if start_date and booking.appointment_date < start_date:
            continue
        if end_date and booking.appointment_date > end_date:
            continue
        if status_filter and _clean_text(booking.status).lower() != status_filter.lower():
            continue
        customer_name = (
            f"{booking.customer.first_name} {booking.customer.last_name}".strip()
            if booking.customer
            else ""
        )
        employee_name = _clean_text(getattr(booking.barber, "display_name", ""))
        if not _matches_term(
            term, customer_name, employee_name, booking.status, booking.notes
        ):
            continue
        result.append(booking)
    return result


def _booking_rows(bookings: list[Appointment]) -> list[list]:
    rows = []
    for booking in bookings:
        customer_name = (
            f"{booking.customer.first_name} {booking.customer.last_name}".strip()
            if booking.customer
            else ""
        )
        employee_name = _clean_text(getattr(booking.barber, "display_name", ""))
        services = ", ".join(
            _clean_text(item.service_name_snapshot) for item in (booking.services or [])
        )
        rows.append([
            booking.id,
            customer_name,
            employee_name,
            booking.appointment_date.isoformat() if booking.appointment_date else "",
            booking.appointment_time.strftime("%H:%M") if booking.appointment_time else "",
            _clean_text(booking.status),
            services,
            _safe_float(booking.total_estimated_price),
            _clean_text(booking.notes),
        ])
    return rows


def _query_expenses(
    db: Session,
    *,
    search: str | None,
    q: str | None,
    category: str | None,
    payment_method: str | None,
    status: str | None,
    created_by: int | None,
    start_date: date | None,
    end_date: date | None,
) -> list[Expense]:
    if start_date and end_date and start_date > end_date:
        raise HTTPException(status_code=400, detail="تاريخ البداية يجب أن يسبق تاريخ النهاية")
    term = _optional_text(search) or _optional_text(q)
    category_filter = _optional_text(category)
    payment_filter = _optional_text(payment_method)
    status_filter = _optional_text(status)

    query = expense_scope(
        db.query(Expense).options(joinedload(Expense.created_by_user)),
        start_date,
        end_date,
        status=None,
    ).order_by(Expense.expense_date.desc(), Expense.id.desc())
    if category_filter:
        query = query.filter(Expense.category == category_filter)
    if payment_filter:
        query = query.filter(Expense.payment_method == payment_filter)
    if status_filter:
        query = query.filter(Expense.status == status_filter)
    if created_by is not None:
        query = query.filter(Expense.created_by_user_id == created_by)
    if term:
        pattern = f"%{term}%"
        query = query.filter(
            Expense.title.ilike(pattern)
            | Expense.description.ilike(pattern)
            | Expense.category.ilike(pattern)
        )
    return query.all()


# The ledger export is a column registry, not a fixed tuple: the UI can ask
# for a subset (the exact columns it shows) and every format shares the same
# order and labels. Keys are stable API values; labels are what the file shows.
EXPENSE_COLUMN_KEYS = [
    "expense_date",
    "title",
    "category",
    "amount",
    "payment_method",
    "status",
    "creator_name",
    "description",
    "id",
    "recipient_name",
    "business_date",
    "created_at",
    "updated_at",
    "creator_username",
    "creator_role",
    "created_by_user_id",
    "invoice_image_url",
    "reference_type",
    "reference_id",
    "shift_id",
    "cash_transaction_id",
    "internal_notes",
]

EXPENSE_COLUMN_LABELS = {
    "expense_date": "التاريخ",
    "title": "العنوان",
    "category": "التصنيف",
    "amount": "المبلغ",
    "payment_method": "طريقة الدفع",
    "status": "الحالة",
    "creator_name": "المسجل بواسطة",
    "description": "ملاحظات",
    "id": "رقم المصروف",
    "recipient_name": "المستفيد / المورد",
    "business_date": "تاريخ اليوم المحاسبي",
    "created_at": "تاريخ الإنشاء",
    "updated_at": "آخر تحديث",
    "creator_username": "اسم مستخدم المنشئ",
    "creator_role": "دور المنشئ",
    "created_by_user_id": "رقم مستخدم المنشئ",
    "invoice_image_url": "رابط الفاتورة",
    "reference_type": "نوع المرجع",
    "reference_id": "رقم المرجع",
    "shift_id": "رقم الوردية",
    "cash_transaction_id": "رقم حركة الخزينة",
    "internal_notes": "ملاحظات داخلية",
}

EXPENSE_COLUMNS = [EXPENSE_COLUMN_LABELS[key] for key in EXPENSE_COLUMN_KEYS]


def _selected_expense_columns(raw: str | None) -> list[str]:
    """Parse `columns=a,b,c` against the registry, keeping the registry order."""
    if raw is None or not raw.strip():
        return list(EXPENSE_COLUMN_KEYS)
    requested = {part.strip() for part in raw.split(",") if part.strip()}
    unknown = sorted(requested - set(EXPENSE_COLUMN_KEYS))
    if unknown:
        raise HTTPException(
            status_code=400,
            detail=f"أعمدة غير مدعومة: {', '.join(unknown)}",
        )
    if not requested:
        raise HTTPException(status_code=400, detail="اختر عموداً واحداً على الأقل")
    return [key for key in EXPENSE_COLUMN_KEYS if key in requested]


def _expense_columns_for(raw: str | None) -> list[str]:
    return [EXPENSE_COLUMN_LABELS[key] for key in _selected_expense_columns(raw)]


def _expense_row_dict(exp: Expense, reveal_private: bool) -> dict:
    creator = exp.created_by_user
    return {
        "expense_date": exp.expense_date.strftime("%Y-%m-%d %H:%M") if exp.expense_date else "",
        "title": _clean_text(exp.title),
        "category": _clean_text(exp.category),
        "amount": _safe_float(exp.amount),
        "payment_method": _clean_text(exp.payment_method),
        "status": _clean_text(exp.status),
        "creator_name": _clean_text(creator.full_name or creator.username) if creator else "",
        "description": _clean_text(exp.description),
        "id": exp.id,
        "recipient_name": _clean_text(exp.recipient_name),
        "business_date": exp.business_date.isoformat() if exp.business_date else "",
        "created_at": exp.created_at.strftime("%Y-%m-%d %H:%M") if exp.created_at else "",
        "updated_at": exp.updated_at.strftime("%Y-%m-%d %H:%M") if exp.updated_at else "",
        "creator_username": _clean_text(creator.username) if creator else "",
        "creator_role": _clean_text(creator.role) if creator else "",
        "created_by_user_id": exp.created_by_user_id or "",
        "invoice_image_url": _clean_text(exp.invoice_image_url),
        "reference_type": _clean_text(exp.reference_type),
        "reference_id": exp.reference_id or "",
        "shift_id": exp.shift_id or "",
        "cash_transaction_id": exp.cash_transaction_id or "",
        "internal_notes": _clean_text(exp.internal_notes) if reveal_private else "",
    }


def _expense_rows(
    expenses: list[Expense],
    *,
    reveal_private: bool = False,
    columns: str | None = None,
) -> list[list]:
    keys = _selected_expense_columns(columns)
    return [
        [_expense_row_dict(exp, reveal_private)[key] for key in keys]
        for exp in expenses
    ]


def _expense_export_metadata(
    current_user: User,
    expenses: list[Expense],
    *,
    columns: str | None,
    start_date: date | None = None,
    end_date: date | None = None,
    search: str | None = None,
    category: str | None = None,
    payment_method: str | None = None,
    status: str | None = None,
    created_by: int | None = None,
) -> dict[str, str]:
    """Provenance sheet: what was exported, by whom, with which filters."""
    filters = []
    if start_date:
        filters.append(f"من {start_date.isoformat()}")
    if end_date:
        filters.append(f"إلى {end_date.isoformat()}")
    if search:
        filters.append(f"بحث: {search}")
    if category:
        filters.append(f"تصنيف: {category}")
    if payment_method:
        filters.append(f"طريقة دفع: {payment_method}")
    if status:
        filters.append(f"حالة: {status}")
    if created_by is not None:
        filters.append(f"منشئ #{created_by}")
    total = sum(_safe_float(exp.amount) for exp in expenses)
    return {
        "وقت التصدير": salon_now().strftime("%Y-%m-%d %H:%M"),
        "المستخدم": current_user.full_name or current_user.username,
        "اسم المستخدم": current_user.username,
        "الدور": _clean_text(current_user.role),
        "الفلاتر": " · ".join(filters) or "بدون فلاتر",
        "عدد الصفوف": str(len(expenses)),
        "إجمالي المبلغ": f"{total:.2f}",
        "عدد الأعمدة": str(len(_selected_expense_columns(columns))),
    }


def _query_archive_expenses(
    db: Session,
    *,
    start_date: date | None,
    end_date: date | None,
    search: str | None,
    category: str | None,
    payment_method: str | None,
    created_by: int | None,
    sort_by: str,
    sort_dir: str,
) -> list[Expense]:
    if start_date and end_date and start_date > end_date:
        raise HTTPException(status_code=400, detail="تاريخ البداية يجب أن يسبق تاريخ النهاية")
    query = expense_scope(
        db.query(Expense).options(joinedload(Expense.created_by_user)),
        start_date,
        end_date,
        status=EXPENSE_MOVED,
    )
    category_filter = _optional_text(category)
    payment_filter = _optional_text(payment_method)
    if category_filter:
        query = query.filter(Expense.category == category_filter)
    if payment_filter:
        query = query.filter(Expense.payment_method == payment_filter)
    if created_by is not None:
        query = query.filter(Expense.created_by_user_id == created_by)
    term = _optional_text(search)
    if term:
        pattern = f"%{term}%"
        query = query.filter(
            Expense.title.ilike(pattern) | Expense.description.ilike(pattern)
        )

    # Same business-day ordering as the archive screen (ARCHIVE_SORT_COLUMNS).
    sort_column = ARCHIVE_SORT_COLUMNS.get(sort_by)
    if sort_column is None or sort_dir not in {"asc", "desc"}:
        raise HTTPException(status_code=400, detail="فرز غير مدعوم")
    direction = sort_column.desc() if sort_dir == "desc" else sort_column.asc()
    id_direction = Expense.id.desc() if sort_dir == "desc" else Expense.id.asc()
    return query.order_by(direction, id_direction).all()


PAYROLL_SORT_COLUMNS = {
    "net_salary": PayrollRecord.net_salary,
    "base_salary": PayrollRecord.base_salary,
    "employee_name_snapshot": PayrollRecord.employee_name_snapshot,
    "status": PayrollRecord.status,
    "created_at": PayrollRecord.created_at,
}


def _query_payroll(
    db: Session,
    *,
    month: int | None,
    year: int | None,
    status: str | None,
    employee_id: int | None,
    start_year: int | None = None,
    end_year: int | None = None,
    q: str | None = None,
    ids: list[int] | None = None,
    sort: str | None = None,
) -> list[PayrollRecord]:
    if sort:
        desc = sort.startswith("-")
        field = sort[1:] if desc else sort
        if field == "period":
            order = (
                [PayrollRecord.period_year.desc(), PayrollRecord.period_month.desc(), PayrollRecord.id.desc()]
                if desc
                else [PayrollRecord.period_year.asc(), PayrollRecord.period_month.asc(), PayrollRecord.id.asc()]
            )
        elif field in PAYROLL_SORT_COLUMNS:
            column = PAYROLL_SORT_COLUMNS[field]
            order = [column.desc() if desc else column.asc(), PayrollRecord.id.desc() if desc else PayrollRecord.id.asc()]
        else:
            raise HTTPException(status_code=400, detail=f"Unsupported payroll export sort field: {field}")
        query = db.query(PayrollRecord).order_by(*order)
    else:
        query = db.query(PayrollRecord).order_by(PayrollRecord.id.desc())
    if ids:
        query = query.filter(PayrollRecord.id.in_(ids))
    if month:
        query = query.filter(PayrollRecord.period_month == month)
    if year:
        query = query.filter(PayrollRecord.period_year == year)
    # Year-range + name filters mirror the archive screen, so an export made
    # from filtered results carries the same rows the owner is looking at.
    # (Technically the caller still passes month/year for a single period;
    # the archive screen sends `month` plus the year range instead.)
    if start_year:
        query = query.filter(PayrollRecord.period_year >= start_year)
    if end_year:
        query = query.filter(PayrollRecord.period_year <= end_year)
    if status:
        query = query.filter(PayrollRecord.status == status)
    if employee_id:
        query = query.filter(PayrollRecord.employee_id == employee_id)
    if q and q.strip():
        query = query.filter(PayrollRecord.employee_name_snapshot.ilike(f"%{q.strip()}%"))

    return query.all()


def _payroll_rows(records: list[PayrollRecord], columns: list[str] | None = None) -> list[list]:
    if columns:
        return [
            [PAYROLL_EXPORT_COLUMNS[key][1](record) for key in columns]
            for record in records
        ]
    return [
        [
            record.employee_name_snapshot,
            record.period_month,
            record.period_year,
            _safe_float(record.base_salary),
            _safe_float(record.commission_amount),
            _safe_float(record.bonus_amount),
            _safe_float(record.deduction_amount),
            _safe_float(record.advance_amount),
            _safe_float(record.net_salary),
            _clean_text(record.status),
            record.payment_date.strftime("%Y-%m-%d") if record.payment_date else "",
        ]
        for record in records
    ]


def _resolve_payroll_export_columns(raw: str | None) -> list[str]:
    """Validates a comma-separated column key list against the registry."""
    if not raw or not str(raw).strip():
        return list(DEFAULT_PAYROLL_EXPORT_COLUMNS)
    keys = [key.strip() for key in str(raw).split(",") if key.strip()]
    unknown = [key for key in keys if key not in PAYROLL_EXPORT_COLUMNS]
    if unknown:
        raise HTTPException(status_code=400, detail=f"Unknown payroll export columns: {unknown}")
    return keys or list(DEFAULT_PAYROLL_EXPORT_COLUMNS)


def _revenue_date_window(
period: str | None, start_date: date | None, end_date: date | None):
    today = salon_now().date()
    normalized_period = _clean_text(period).lower()
    if start_date or end_date:
        return start_date, end_date, normalized_period or "custom"
    if normalized_period in {"daily", "day"}:
        return today, today, "daily"
    if normalized_period in {"weekly", "week"}:
        return today - timedelta(days=6), today, "week"
    if normalized_period in {"monthly", "month"}:
        return today.replace(day=1), today, "month"
    return None, None, normalized_period or "all"


def _revenue_rows(
    db: Session,
    *,
    period: str | None,
    start_date: date | None,
    end_date: date | None,
) -> tuple[list[list], str]:
    effective_start, effective_end, period_label = _revenue_date_window(
        period,
        start_date,
        end_date,
    )
    
    # Every exported figure must describe the same money the screen shows:
    # no drafts, no voided invoices, and only approved expenses. The scopes
    # live in `financial_summary` so a rule change reaches the PDF/Excel too.
    start_utc = salon_day_bounds_utc(effective_start)[0] if effective_start else None
    end_utc = salon_day_bounds_utc(effective_end)[1] if effective_end else None

    # Only the columns the daily table needs — no ORM relationships, no pages
    # of full invoice objects to add up in Python.
    invoices = (
        invoice_scope(
            db.query(Invoice.total_amount, Invoice.created_at), start_utc, end_utc
        )
        .order_by(Invoice.created_at.asc())
        .all()
    )
    expenses_list = expense_scope(
        db.query(Expense.amount, Expense.business_date, Expense.expense_date),
        effective_start,
        effective_end,
        status=EXPENSE_MOVED,
    ).all()

    grouped = defaultdict(lambda: {"revenue": 0.0, "expenses": 0.0, "invoice_count": 0})

    for total_amount, created_at in invoices:
        if created_at is None:
            continue
        day = utc_to_salon_naive(created_at).date()
        grouped[day]["revenue"] += _safe_float(total_amount)
        grouped[day]["invoice_count"] += 1

    for amount, business_date, expense_date in expenses_list:
        day = business_date or (utc_to_salon_naive(expense_date).date() if expense_date else None)
        if not day:
            continue
        grouped[day]["expenses"] += _safe_float(amount)

    _guard_export_size(grouped, "تقرير الإيرادات")
    rows = []
    for current_date in sorted(grouped.keys()):
        revenue = grouped[current_date]["revenue"]
        expenses = grouped[current_date]["expenses"]
        rows.append([
            current_date.isoformat(),
            revenue,
            expenses,
            revenue - expenses,
            grouped[current_date]["invoice_count"],
        ])
    return rows, period_label


def _report_suffix(start_date: date | None, end_date: date | None, period_label: str) -> str:
    if start_date and end_date:
        if start_date == end_date:
            return start_date.isoformat()
        return f"{start_date.isoformat()}_{end_date.isoformat()}"
    if start_date:
        return start_date.isoformat()
    return f"{period_label}_{salon_now().date().isoformat()}"


EMPLOYEE_COLUMNS = [
    "كود الموظف",
    "الاسم",
    "الوظيفة",
    "الهاتف الأساسي",
    "الهاتف الإضافي",
    "المحافظة",
    "المدينة",
    "العنوان",
    "الحالة",
    "المرتب الأساسي",
    "نسبة العمولة",
    "تاريخ التعيين",
]
CUSTOMER_COLUMNS = [
    "كود العميل",
    "الاسم",
    "الهاتف",
    "عدد الزيارات",
    "آخر زيارة",
    "إجمالي الإنفاق",
    "الحالة",
]
# The archive is a different dataset with different questions: when and why
# was the customer removed, and by whom. Reusing CUSTOMER_COLUMNS would have
# exported active-customer fields for deleted rows and lost the audit trail.
CUSTOMER_ARCHIVE_COLUMNS = [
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
# Stable keys for the `columns` param, positional against
# CUSTOMER_ARCHIVE_COLUMNS: `_query_archived_customers` returns positional
# rows, so selecting columns picks row indices rather than rebuilding them.
# The full list in order reproduces the existing export byte-for-byte.
CUSTOMER_ARCHIVE_COLUMN_KEYS = [
    "id",
    "name",
    "phone",
    "second_phone",
    "email",
    "loyalty_tier",
    "loyalty_points",
    "visits_count",
    "total_spent",
    "archived_at",
    "archive_reason",
    "deleted_by",
]


def _resolve_customer_archive_columns(raw: str | None) -> list[int]:
    """Row indices for `columns=a,b,c` against CUSTOMER_ARCHIVE_COLUMNS.

    Lenient by design: unknown keys are dropped and an empty selection falls
    back to the full set, so a stale UI column list degrades to the complete
    archive export instead of failing the button.
    """
    all_indexes = list(range(len(CUSTOMER_ARCHIVE_COLUMNS)))
    if raw is None or not raw.strip():
        return all_indexes
    requested = {part.strip() for part in raw.split(",") if part.strip()}
    indexes = [
        index
        for index, key in enumerate(CUSTOMER_ARCHIVE_COLUMN_KEYS)
        if key in requested
    ]
    return indexes or all_indexes
INVOICE_COLUMNS = [
    "رقم الفاتورة",
    "التاريخ",
    "العميل",
    "الموظف / الحلاق",
    "الإجمالي",
    "الخصم",
    "النهائي",
    "طريقة الدفع",
    "الحالة",
]
# The printable statement keeps the first eight columns: the receipt date,
# identity, amount and payment fields that fit an A4 page.
EXPENSE_PDF_COLUMNS = EXPENSE_COLUMNS[:8]
PAYROLL_COLUMNS = [
    "الموظف",
    "الشهر",
    "السنة",
    "الراتب الأساسي",
    "العمولة",
    "المكافآت",
    "الخصومات",
    "السلف",
    "الصافي",
    "الحالة",
    "تاريخ الصرف",
]
# Export-builder registry: stable keys the archive UI offers as columns.
# The first eleven mirror PAYROLL_COLUMNS order exactly, so omitting the
# `columns` param reproduces today's export byte-for-byte.
PAYROLL_EXPORT_COLUMNS = {
    "employee": ("الموظف", lambda r: r.employee_name_snapshot or ""),
    "month": ("الشهر", lambda r: r.period_month),
    "year": ("السنة", lambda r: r.period_year),
    "base_salary": ("الراتب الأساسي", lambda r: _safe_float(r.base_salary)),
    "commission": ("العمولة", lambda r: _safe_float(r.commission_amount)),
    "bonus": ("المكافآت", lambda r: _safe_float(r.bonus_amount)),
    "deductions": ("الخصومات", lambda r: _safe_float(r.deduction_amount)),
    "advances": ("السلف", lambda r: _safe_float(r.advance_amount)),
    "net": ("الصافي", lambda r: _safe_float(r.net_salary)),
    "status": ("الحالة", lambda r: _clean_text(r.status)),
    "payment_date": ("تاريخ الصرف", lambda r: r.payment_date.strftime("%Y-%m-%d") if r.payment_date else ""),
    "role": ("الوظيفة", lambda r: _clean_text(r.role_snapshot)),
    "payment_method": ("طريقة الدفع", lambda r: _clean_text(r.payment_method)),
}
DEFAULT_PAYROLL_EXPORT_COLUMNS = [
    "employee",
    "month",
    "year",
    "base_salary",
    "commission",
    "bonus",
    "deductions",
    "advances",
    "net",
    "status",
    "payment_date",
]
SERVICE_COLUMNS = [
    "اسم الخدمة",
    "التصنيف",
    "السعر",
    "المدة",
    "الحالة",
]
PRODUCT_COLUMNS = [
    "اسم المنتج",
    "الباركود",
    "الكمية",
    "سعر الشراء",
    "سعر البيع",
    "الحالة",
]
REVENUE_COLUMNS = [
    "التاريخ",
    "الإيرادات",
    "المصروفات",
    "صافي الربح",
    "عدد الفواتير",
]
BOOKING_COLUMNS = [
    "رقم الحجز",
    "العميل",
    "الحلاق",
    "التاريخ",
    "الوقت",
    "الحالة",
    "الخدمات",
    "الإجمالي",
    "ملاحظات",
]
# The barber's own earnings export answers the same question the commission
# table on /barber/earnings answers, so it carries the same columns in the
# same order — including العمولة (what the barber actually earns on the row)
# and a الحالة that distinguishes "collected at the till" from "already rode
# a payslip".
BARBER_EARNINGS_COLUMNS = [
    "التاريخ",
    "رقم الفاتورة",
    "العميل",
    "الخدمة",
    "المبلغ",
    "العمولة",
    "الحالة",
]


@router.get("/employees/excel", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_employees_excel(
    search: str | None = Query(default=None),
    q: str | None = Query(default=None),
    status: str | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    rows = _employee_rows(_query_employees(db, search=search, q=q, status=status))
    log_activity(db, user_id=current_user.id, action="export", entity_type="employee", description="تصدير قائمة الموظفين (Excel)")
    return _make_excel_response(
        sheet_name="Employees",
        columns=EMPLOYEE_COLUMNS,
        rows=rows,
        base_name="employees",
    )


@router.get("/employees/csv", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_employees_csv(
    search: str | None = Query(default=None),
    q: str | None = Query(default=None),
    status: str | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    rows = _employee_rows(_query_employees(db, search=search, q=q, status=status))
    log_activity(db, user_id=current_user.id, action="export", entity_type="employee", description="تصدير قائمة الموظفين (CSV)")
    return _make_csv_response(columns=EMPLOYEE_COLUMNS, rows=rows, base_name="employees")


# ── Employee archive (resigned rows) ─────────────────────────────────────────
#
# The archive is the roster's departure record: `GET /employees/archive` lists
# employees whose Employee row is `status == "resigned"` with the trail of when,
# why and who archived them. These exports carry that same scope as a file —
# the live `/employees/excel` only knows active/inactive (`user.is_active`) and
# cannot answer "who left, and when".

# Column registry — same mechanism as the expense/payroll exports: stable keys
# the UI can ask for via `columns=`, Arabic labels in file order. The default
# key list reproduces the archive page's own column set.
EMPLOYEE_ARCHIVE_COLUMN_KEYS = [
    "id",
    "full_name",
    "username",
    "role",
    "phone_primary",
    "phone_secondary",
    "city",
    "governorate",
    "hire_date",
    "base_salary",
    "commission_rate",
    "archived_at",
    "archive_reason",
    "archived_by",
]

EMPLOYEE_ARCHIVE_COLUMN_LABELS = {
    "id": "كود الموظف",
    "full_name": "الاسم",
    "username": "اسم المستخدم",
    "role": "الدور",
    "phone_primary": "الهاتف الأساسي",
    "phone_secondary": "الهاتف الإضافي",
    "city": "المدينة",
    "governorate": "المحافظة",
    "hire_date": "تاريخ التعيين",
    "base_salary": "المرتب الأساسي",
    "commission_rate": "نسبة العمولة",
    "archived_at": "تاريخ الأرشفة",
    "archive_reason": "سبب الأرشفة",
    "archived_by": "أرشف بواسطة",
}


def _resolve_employee_archive_columns(raw: str | None) -> list[str]:
    """Parse `columns=a,b,c` against the archive registry.

    Lenient by design: unknown keys are dropped and an empty selection falls
    back to the full default set, so a stale UI column list degrades to the
    complete archive export instead of failing the button.
    """
    if raw is None or not raw.strip():
        return list(EMPLOYEE_ARCHIVE_COLUMN_KEYS)
    requested = {part.strip() for part in raw.split(",") if part.strip()}
    selected = [key for key in EMPLOYEE_ARCHIVE_COLUMN_KEYS if key in requested]
    return selected or list(EMPLOYEE_ARCHIVE_COLUMN_KEYS)


def _employee_archive_row_dict(emp: Employee) -> dict:
    """One archive row as key → value, defensive like `_employee_rows`.

    A resigned employee may have no login account (`linked_user` is NULL) and
    may predate the archive trail columns (`archived_at`/`archive_reason`/
    `archived_by` are NULL), so every optional field degrades to an empty
    value instead of raising.
    """
    user = emp.linked_user
    archived_by = emp.archived_by
    archived_by_name = ""
    if archived_by is not None:
        archived_by_name = (
            _clean_text(getattr(archived_by, "full_name", None))
            or _clean_text(archived_by.username)
        )
    return {
        "id": emp.id,
        "full_name": _clean_text(emp.full_name),
        "username": _clean_text(getattr(user, "username", "")),
        "role": _role_label(getattr(user, "role", None)) if user is not None else "",
        "phone_primary": _clean_text(emp.phone_primary),
        "phone_secondary": _clean_text(emp.phone_secondary),
        "city": _clean_text(emp.city),
        "governorate": _clean_text(emp.governorate),
        "hire_date": utc_to_salon_naive(emp.hire_date).strftime("%Y-%m-%d") if emp.hire_date else "",
        "base_salary": _safe_float(emp.base_salary),
        "commission_rate": _safe_float(emp.commission_rate),
        "archived_at": emp.archived_at.strftime("%Y-%m-%d %H:%M") if emp.archived_at else "",
        "archive_reason": _clean_text(emp.archive_reason),
        "archived_by": archived_by_name,
    }


def _employee_archive_rows(employees: list[Employee], columns: list[str]) -> list[list]:
    return [
        [_employee_archive_row_dict(emp)[key] for key in columns]
        for emp in employees
    ]


def _query_archived_employees(db: Session, *, q: str | None) -> list[Employee]:
    """Archived (resigned) employees for the archive export.

    Mirrors `GET /employees/archive`: `status == "resigned"` only, most recent
    departure first, and rows that left before the archive kept a date sort
    after every dated one. The free-text search covers the same fields the
    archive screen searches (name, phone, archive reason).
    """
    term = _optional_text(q)
    employees = (
        db.query(Employee)
        .options(joinedload(Employee.linked_user), joinedload(Employee.archived_by))
        .filter(Employee.status == "resigned")
        .order_by(
            case((Employee.archived_at.is_(None), 1), else_=0).asc(),
            Employee.archived_at.desc(),
            Employee.id.desc(),
        )
        .all()
    )
    result = []
    for emp in employees:
        if not _matches_term(term, emp.full_name, emp.phone_primary, emp.archive_reason):
            continue
        result.append(emp)
    return result


@router.get("/employees/archive/excel", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_employees_archive_excel(
    q: str | None = Query(default=None),
    columns: str | None = Query(default=None, description="Comma-separated export column keys"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    """Export the employee archive (resigned rows + archive metadata).

    Same gate as `GET /employees/excel`; the scope mirrors
    `GET /employees/archive` (status == "resigned", newest departure first).
    """
    column_keys = _resolve_employee_archive_columns(columns)
    rows = _employee_archive_rows(_query_archived_employees(db, q=q), column_keys)
    log_activity(
        db,
        user_id=current_user.id,
        action="export",
        entity_type="employee",
        description=_archive_export_description(
            "Excel", "أرشيف الموظفين", len(rows), q=_optional_text(q)
        ),
    )
    return _make_excel_response(
        sheet_name="EmployeesArchive",
        columns=[EMPLOYEE_ARCHIVE_COLUMN_LABELS[key] for key in column_keys],
        rows=rows,
        base_name="employees_archive",
    )


@router.get("/employees/archive/csv", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_employees_archive_csv(
    q: str | None = Query(default=None),
    columns: str | None = Query(default=None, description="Comma-separated export column keys"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    """CSV twin of `GET /exports/employees/archive/excel` — same rows, same gates."""
    column_keys = _resolve_employee_archive_columns(columns)
    rows = _employee_archive_rows(_query_archived_employees(db, q=q), column_keys)
    log_activity(
        db,
        user_id=current_user.id,
        action="export",
        entity_type="employee",
        description=_archive_export_description(
            "CSV", "أرشيف الموظفين", len(rows), q=_optional_text(q)
        ),
    )
    return _make_csv_response(
        columns=[EMPLOYEE_ARCHIVE_COLUMN_LABELS[key] for key in column_keys],
        rows=rows,
        base_name="employees_archive",
    )


def _customer_export_description(fmt: str, row_count: int, **filters) -> str:
    """One audit line per PII export: how many rows, under which filters.

    The old line said only "تصدير قائمة العملاء" with no volume or scope, which
    cannot answer "what exactly left the building" after the fact.
    """
    applied = "، ".join(f"{key}={value}" for key, value in filters.items() if value)
    suffix = f" - {applied}" if applied else ""
    return f"تصدير قائمة العملاء ({fmt}) - {row_count} صف{suffix}"


def _archive_export_description(fmt: str, label: str, row_count: int, **filters) -> str:
    """One audit line per archive export: how many rows, under which filters.

    Mirrors `_customer_export_description` — an archive file carries the same
    data weight as the live list, so the trail says what left the building,
    how much of it, and scoped to which filter.
    """
    applied = "، ".join(f"{key}={value}" for key, value in filters.items() if value)
    suffix = f" - {applied}" if applied else ""
    return f"تصدير {label} ({fmt}) - {row_count} صف{suffix}"


@router.get("/customers/excel", dependencies=[Depends(CUSTOMERS_EXPORT_LIMIT)])
def export_customers_excel(
    search: str | None = Query(default=None),
    q: str | None = Query(default=None),
    start_date: str | None = Query(default=None),
    end_date: str | None = Query(default=None),
    status: str | None = Query(default=None),
    segment: str | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    _enforce_export_permission(db, current_user)
    ensure_page_access(current_user, "/customers")
    rows = _query_customers(
        db,
        search=search,
        q=q,
        start_date=_parse_optional_date(start_date),
        end_date=_parse_optional_date(end_date),
        status=status,
        segment=segment,
    )
    _guard_export_size(rows, "تصدير العملاء")
    log_activity(
        db,
        user_id=current_user.id,
        action="export",
        entity_type="customer",
        description=_customer_export_description(
            "Excel",
            len(rows),
            search=search or q,
            start_date=start_date,
            end_date=end_date,
            status=status,
            segment=segment,
        ),
    )
    return _make_excel_response(
        sheet_name="Customers",
        columns=CUSTOMER_COLUMNS,
        rows=rows,
        base_name="customers",
    )


@router.get("/customers/csv", dependencies=[Depends(CUSTOMERS_EXPORT_LIMIT)])
def export_customers_csv(
    search: str | None = Query(default=None),
    q: str | None = Query(default=None),
    start_date: str | None = Query(default=None),
    end_date: str | None = Query(default=None),
    status: str | None = Query(default=None),
    segment: str | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    _enforce_export_permission(db, current_user)
    ensure_page_access(current_user, "/customers")
    rows = _query_customers(
        db,
        search=search,
        q=q,
        start_date=_parse_optional_date(start_date),
        end_date=_parse_optional_date(end_date),
        status=status,
        segment=segment,
    )
    _guard_export_size(rows, "تصدير العملاء")
    log_activity(
        db,
        user_id=current_user.id,
        action="export",
        entity_type="customer",
        description=_customer_export_description(
            "CSV",
            len(rows),
            search=search or q,
            start_date=start_date,
            end_date=end_date,
            status=status,
            segment=segment,
        ),
    )
    return _make_csv_response(columns=CUSTOMER_COLUMNS, rows=rows, base_name="customers")


@router.get("/customers/archive/excel", dependencies=[Depends(CUSTOMERS_EXPORT_LIMIT)])
def export_archived_customers_excel(
    q: str | None = Query(default=None),
    columns: str | None = Query(default=None, description="Comma-separated export column keys"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    """Export the customer archive (deleted rows + archive metadata).

    Same viewer gate as `GET /customers/archive`; the export-restriction
    policy still applies on top. `columns` selects a subset of the archive
    columns by key; absent/empty keeps the full default set byte-identical.
    """
    _enforce_export_permission(db, current_user)
    rows = _query_archived_customers(db, q=q)
    _guard_export_size(rows, "تصدير أرشيف العملاء")
    log_activity(
        db,
        user_id=current_user.id,
        action="export",
        entity_type="customer",
        description=f"تصدير أرشيف العملاء (Excel) - {len(rows)} صف",
    )
    column_indexes = _resolve_customer_archive_columns(columns)
    return _make_excel_response(
        sheet_name="Archived Customers",
        columns=[CUSTOMER_ARCHIVE_COLUMNS[index] for index in column_indexes],
        rows=[[row[index] for index in column_indexes] for row in rows],
        base_name="customers_archive",
    )


@router.get("/bookings/excel", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_bookings_excel(
    search: str | None = Query(default=None),
    q: str | None = Query(default=None),
    status: str | None = Query(default=None),
    start_date: str | None = Query(default=None),
    end_date: str | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    _enforce_export_permission(db, current_user)
    rows = _booking_rows(
        _query_bookings(
            db,
            search=search,
            q=q,
            status=status,
            start_date=_parse_optional_date(start_date),
            end_date=_parse_optional_date(end_date),
        )
    )
    log_activity(db, user_id=current_user.id, action="export", entity_type="appointment", description="تصدير قائمة الحجوزات (Excel)")
    return _make_excel_response(
        sheet_name="Bookings",
        columns=BOOKING_COLUMNS,
        rows=rows,
        base_name="bookings",
    )


@router.get("/bookings/csv", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_bookings_csv(
    search: str | None = Query(default=None),
    q: str | None = Query(default=None),
    status: str | None = Query(default=None),
    start_date: str | None = Query(default=None),
    end_date: str | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    _enforce_export_permission(db, current_user)
    rows = _booking_rows(
        _query_bookings(
            db,
            search=search,
            q=q,
            status=status,
            start_date=_parse_optional_date(start_date),
            end_date=_parse_optional_date(end_date),
        )
    )
    log_activity(db, user_id=current_user.id, action="export", entity_type="appointment", description="تصدير قائمة الحجوزات (CSV)")
    return _make_csv_response(columns=BOOKING_COLUMNS, rows=rows, base_name="bookings")


@router.get("/invoices/excel", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_invoices_excel(
    search: str | None = Query(default=None),
    q: str | None = Query(default=None),
    payment_method: str | None = Query(default=None),
    status: str | None = Query(default=None),
    start_date: str | None = Query(default=None),
    end_date: str | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    _enforce_export_permission(db, current_user)
    rows = _invoice_rows(
        _query_invoices(
            db,
            search=search,
            q=q,
            payment_method=payment_method,
            status=status,
            start_date=_parse_optional_date(start_date),
            end_date=_parse_optional_date(end_date),
        )
    )
    log_activity(db, user_id=current_user.id, action="export", entity_type="invoice", description="تصدير قائمة الفواتير (Excel)")
    return _make_excel_response(
        sheet_name="Invoices",
        columns=INVOICE_COLUMNS,
        rows=rows,
        base_name="invoices",
    )


@router.get("/invoices/csv", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_invoices_csv(
    search: str | None = Query(default=None),
    q: str | None = Query(default=None),
    payment_method: str | None = Query(default=None),
    status: str | None = Query(default=None),
    start_date: str | None = Query(default=None),
    end_date: str | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    _enforce_export_permission(db, current_user)
    rows = _invoice_rows(
        _query_invoices(
            db,
            search=search,
            q=q,
            payment_method=payment_method,
            status=status,
            start_date=_parse_optional_date(start_date),
            end_date=_parse_optional_date(end_date),
        )
    )
    log_activity(db, user_id=current_user.id, action="export", entity_type="invoice", description="تصدير قائمة الفواتير (CSV)")
    return _make_csv_response(columns=INVOICE_COLUMNS, rows=rows, base_name="invoices")


# ── Invoice archive (closed months) ──────────────────────────────────────────
#
# The invoice archive is the month-lock record: `month_closures` says which
# months are locked, and only FINAL invoices of those months belong to it
# (the same definition `GET /invoices/archive/monthly` counts). The live
# `/invoices/excel` knows nothing about month locks, so it cannot answer
# "what did the locked months actually contain". Voided invoices stay in the
# file, marked ملغاة — the archive UI shows them with a badge, and the export
# must not silently drop them.

# Column registry — same mechanism as the employee/payroll exports: stable
# keys the UI can ask for via `columns=`, Arabic labels in file order.
INVOICE_ARCHIVE_COLUMN_KEYS = [
    "invoice_no",
    "month_key",
    "date",
    "customer",
    "employee",
    "total",
    "discount",
    "final",
    "payment_method",
    "status",
]

INVOICE_ARCHIVE_COLUMN_LABELS = {
    "invoice_no": "رقم الفاتورة",
    "month_key": "الشهر",
    "date": "التاريخ",
    "customer": "العميل",
    "employee": "الموظف / الحلاق",
    "total": "الإجمالي",
    "discount": "الخصم",
    "final": "الصافي",
    "payment_method": "طريقة الدفع",
    "status": "الحالة",
}


def _resolve_invoice_archive_columns(raw: str | None) -> list[str]:
    """Parse `columns=a,b,c` against the archive registry.

    Lenient by design: unknown keys are dropped and an empty selection falls
    back to the full default set, so a stale UI column list degrades to the
    complete archive export instead of failing the button.
    """
    if raw is None or not raw.strip():
        return list(INVOICE_ARCHIVE_COLUMN_KEYS)
    requested = {part.strip() for part in raw.split(",") if part.strip()}
    selected = [key for key in INVOICE_ARCHIVE_COLUMN_KEYS if key in requested]
    return selected or list(INVOICE_ARCHIVE_COLUMN_KEYS)


def _parse_month_key(raw: str) -> tuple[int, int]:
    """Validate an archive `YYYY-MM` month key.

    Mirrors the `?month=` validation `GET /invoices` applies: a malformed key
    must not silently widen the export to every closed month, so anything that
    is not a real year-month is a 422 naming the expected format.
    """
    parts = raw.split("-")
    try:
        if len(parts) != 2:
            raise ValueError
        year, month = int(parts[0]), int(parts[1])
    except ValueError:
        raise HTTPException(
            status_code=422,
            detail="صيغة الشهر غير صالحة — استخدم YYYY-MM",
        )
    if not 1 <= month <= 12:
        raise HTTPException(
            status_code=422,
            detail="صيغة الشهر غير صالحة — استخدم YYYY-MM",
        )
    return year, month


def _query_archived_invoices(
    db: Session,
    *,
    month_key: str | None,
    q: str | None,
) -> list[Invoice]:
    """Final invoices of closed months, for the invoice archive export.

    What counts as archived mirrors `GET /invoices/archive/monthly`: a month
    is closed only when a `month_closures` row exists, and only final
    (non-draft) invoices belong to the archive — voided ones included, flagged
    in the status column rather than dropped. With `month_key`, only that
    month's window is exported and an unclosed month yields an empty file;
    without it, every closed month's invoices are exported. Month bucketing
    is salon-local (created_at is stored UTC), matching the archive page.
    """
    closed_months = {
        (int(row.year), int(row.month))
        for row in db.query(MonthClosure).all()
        if row.year is not None and row.month is not None
    }

    if month_key:
        year, month = _parse_month_key(month_key)
        if (year, month) not in closed_months:
            return []
        start, end = _month_bounds(year, month)
        invoices = (
            db.query(Invoice)
            .options(
                joinedload(Invoice.customer),
                joinedload(Invoice.barber),
                joinedload(Invoice.created_by_user),
            )
            .filter(
                Invoice.is_draft.is_(False),
                Invoice.created_at >= start,
                Invoice.created_at < end,
            )
            .order_by(Invoice.id.desc())
            .all()
        )
    else:
        invoices = (
            db.query(Invoice)
            .options(
                joinedload(Invoice.customer),
                joinedload(Invoice.barber),
                joinedload(Invoice.created_by_user),
            )
            .filter(Invoice.is_draft.is_(False))
            .order_by(Invoice.id.desc())
            .all()
        )
        invoices = [
            invoice
            for invoice in invoices
            if invoice.created_at is not None
            and (
                utc_to_salon_naive(invoice.created_at).year,
                utc_to_salon_naive(invoice.created_at).month,
            )
            in closed_months
        ]

    term = _optional_text(q)
    result = []
    for invoice in invoices:
        customer_name = _invoice_customer_name(invoice)
        employee_name = (
            _clean_text(getattr(invoice.barber, "display_name", ""))
            or _clean_text(getattr(invoice.created_by_user, "full_name", ""))
            or _clean_text(getattr(invoice.created_by_user, "username", ""))
        )
        status_label = "ملغاة" if invoice.is_voided else "نهائية"
        if not _matches_term(
            term,
            invoice.invoice_no,
            customer_name,
            employee_name,
            invoice.payment_method,
            status_label,
        ):
            continue
        result.append(invoice)
    return result


def _invoice_archive_rows(invoices: list[Invoice], columns: list[str]) -> list[list]:
    rows = []
    for invoice in invoices:
        local_created = (
            utc_to_salon_naive(invoice.created_at) if invoice.created_at else None
        )
        values = {
            "invoice_no": _clean_text(invoice.invoice_no),
            "month_key": (
                f"{local_created.year:04d}-{local_created.month:02d}"
                if local_created
                else ""
            ),
            "date": invoice.created_at.strftime("%Y-%m-%d %H:%M") if invoice.created_at else "",
            "customer": _invoice_customer_name(invoice),
            "employee": (
                _clean_text(getattr(invoice.barber, "display_name", ""))
                or _clean_text(getattr(invoice.created_by_user, "full_name", ""))
                or _clean_text(getattr(invoice.created_by_user, "username", ""))
            ),
            "total": _safe_float(invoice.total_amount),
            "discount": _safe_float(invoice.discount_amount),
            "final": _safe_float(invoice.total_amount),
            "payment_method": _clean_text(invoice.payment_method),
            "status": "ملغاة" if invoice.is_voided else "نهائية",
        }
        rows.append([values[key] for key in columns])
    return rows


@router.get("/invoices/archive/excel", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_invoices_archive_excel(
    month_key: str | None = Query(default=None, description="YYYY-MM closed month; absent = all closed months"),
    q: str | None = Query(default=None),
    columns: str | None = Query(default=None, description="Comma-separated export column keys"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    """Export the invoice archive: final invoices of closed (locked) months.

    Same gate as `GET /invoices/excel`; the scope mirrors
    `GET /invoices/archive/monthly` (month_closures + non-draft invoices).
    """
    _enforce_export_permission(db, current_user)
    column_keys = _resolve_invoice_archive_columns(columns)
    rows = _invoice_archive_rows(
        _query_archived_invoices(db, month_key=month_key, q=q), column_keys
    )
    log_activity(
        db,
        user_id=current_user.id,
        action="export",
        entity_type="invoice",
        description=_archive_export_description(
            "Excel",
            "أرشيف الفواتير",
            len(rows),
            month_key=_optional_text(month_key),
            q=_optional_text(q),
        ),
    )
    return _make_excel_response(
        sheet_name="InvoicesArchive",
        columns=[INVOICE_ARCHIVE_COLUMN_LABELS[key] for key in column_keys],
        rows=rows,
        base_name="invoices_archive",
        suffix=_optional_text(month_key),
    )


@router.get("/invoices/archive/csv", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_invoices_archive_csv(
    month_key: str | None = Query(default=None, description="YYYY-MM closed month; absent = all closed months"),
    q: str | None = Query(default=None),
    columns: str | None = Query(default=None, description="Comma-separated export column keys"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    """CSV twin of `GET /exports/invoices/archive/excel` — same rows, same gates."""
    _enforce_export_permission(db, current_user)
    column_keys = _resolve_invoice_archive_columns(columns)
    rows = _invoice_archive_rows(
        _query_archived_invoices(db, month_key=month_key, q=q), column_keys
    )
    log_activity(
        db,
        user_id=current_user.id,
        action="export",
        entity_type="invoice",
        description=_archive_export_description(
            "CSV",
            "أرشيف الفواتير",
            len(rows),
            month_key=_optional_text(month_key),
            q=_optional_text(q),
        ),
    )
    return _make_csv_response(
        columns=[INVOICE_ARCHIVE_COLUMN_LABELS[key] for key in column_keys],
        rows=rows,
        base_name="invoices_archive",
        suffix=_optional_text(month_key),
    )


# ── Barber's own earnings (self-service export) ──────────────────────────────
#
# The barber earnings page had no export: the "تصدير" button was removed
# (BER-02) because nothing behind `/exports` was scoped to the caller's own
# employee row. These two endpoints are that scope — the same rows, the same
# closed period window and the same commission the page reports, as a file the
# barber can keep.

# A finance role may export any barber's earnings when asked; everyone else
# asking for a named barber is refused.
_BARBER_SUPERVISOR_ROLES = {"owner", "admin", "manager", "accountant"}


def _barber_earnings_window(period: str) -> tuple[datetime, datetime]:
    """Closed `[start, end)` UTC window for one of the page's periods.

    Local copy on purpose: the canonical helper lives in the barber endpoints
    module, and importing it here would tie two routers that are edited
    independently to each other. What matters is that a row in this file can
    never sum to more than the figure the page shows for the same period —
    which is exactly what an "everything so far" window did before.

    Bounds are expressed with `salon_day_bounds_utc` because `invoices.created_at`
    is stored in UTC while the periods are named in the salon's calendar: a
    "today" built from local midnight against a UTC column shifts by the whole
    UTC offset.
    """
    reference = salon_now().date()
    if period == "today":
        start_day, end_day = reference, reference + timedelta(days=1)
    elif period == "week":
        # Rolling 7 days, ending today inclusive.
        start_day, end_day = reference - timedelta(days=6), reference + timedelta(days=1)
    elif period == "month":
        start_day, end_day = reference.replace(day=1), reference + timedelta(days=1)
    elif period == "year":
        start_day, end_day = reference.replace(month=1, day=1), reference + timedelta(days=1)
    else:
        # Unknown period: the rolling week rather than "everything ever", which
        # is what an unmatched else used to mean.
        start_day, end_day = reference - timedelta(days=6), reference + timedelta(days=1)
    return salon_day_bounds_utc(start_day)[0], salon_day_bounds_utc(end_day)[0]


def _barber_rate_fraction(barber: Employee | None) -> Decimal:
    """The barber's commission rate as a Decimal fraction, e.g. `Decimal("0.15")`.

    A configured **0% is a real setting** — a barber on straight salary earns
    no commission — so it survives; only a NULL column falls back to 15%. This
    is the same rule the barber endpoints use, so the العمولة written here is
    the number the page shows for the same invoice.
    """
    rate = getattr(barber, "commission_rate", None)
    percent = Decimal(str(rate)) if rate is not None else Decimal("15")
    return percent / Decimal("100")


def _barber_commission_amount(subtotal, rate: Decimal) -> Decimal:
    """`subtotal * rate`, quantised to the money scale every report uses."""
    amount = subtotal if isinstance(subtotal, Decimal) else Decimal(str(subtotal or 0))
    return (amount * rate).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _barber_earnings_status(invoice: Invoice, locked_months: set[tuple[int, int]]) -> str:
    """"ملغاة" / "مُرحَّلة للراتب" / "مدفوع" — the three states the page shows.

    "مدفوع" means the till collected it; "مُرحَّلة للراتب" means the invoice's
    month has been closed in the archive and its commission already rode a
    payslip, which is the question the barber is actually asking. A voided
    invoice is neither.
    """
    if invoice.is_voided:
        return "ملغاة"
    created = invoice.created_at
    if created is not None and (created.year, created.month) in locked_months:
        return "مُرحَّلة للراتب"
    return "مدفوع"


def _barber_earnings_rows(db: Session, *, barber_id: int, period: str) -> list[list]:
    """One row per invoice the barber is owed commission on, in the period."""
    window_start, window_end = _barber_earnings_window(period)
    barber = db.query(Employee).filter(Employee.id == barber_id).first()
    rate = _barber_rate_fraction(barber)

    # Which months the archive has finalised: a row from a locked month has
    # been settled, which العمولة alone cannot say.
    locked_months = {
        (row.year, row.month)
        for row in db.query(MonthClosure.year, MonthClosure.month).all()
    }

    invoices = (
        db.query(Invoice)
        .options(joinedload(Invoice.customer), joinedload(Invoice.items))
        .filter(
            Invoice.barber_id == barber_id,
            Invoice.created_at >= window_start,
            Invoice.created_at < window_end,
            Invoice.is_draft == False,  # noqa: E712 — SQL, not Python
        )
        .order_by(Invoice.created_at.desc())
        .limit(500)
        .all()
    )

    rows = []
    for invoice in invoices:
        service_names = [
            name
            for name in (
                _clean_text(getattr(item, "service_name", "")) for item in (invoice.items or [])
            )
            if name
        ]
        voided = bool(invoice.is_voided)
        rows.append([
            invoice.created_at.strftime("%Y-%m-%d %H:%M") if invoice.created_at else "",
            _clean_text(invoice.invoice_no) or f"#{invoice.id}",
            _invoice_customer_name(invoice),
            ", ".join(service_names[:2]) or "خدمة",
            _safe_float(invoice.subtotal_amount),
            # A voided invoice is listed for the record but earns nothing, so
            # it must not add commission the page does not report.
            _safe_float(Decimal("0") if voided else _barber_commission_amount(invoice.subtotal_amount, rate)),
            _barber_earnings_status(invoice, locked_months),
        ])
    return rows


def _barber_earnings_scope(current_user: User, barber_id: int | None) -> int:
    """Resolve whose earnings are being exported, enforcing the self-scope.

    A barber is always scoped to their own employee row: a `barber_id` they
    send is ignored, so a hand-edited query string can never widen the file to
    a colleague's earnings. A supervisor may name any barber; other roles may
    not name one at all. With no `barber_id` the caller's own row is exported.
    """
    role = _clean_text(getattr(current_user, "role", "")).lower()
    if role == "barber":
        own = current_user.barber_id or current_user.employee_id
        if not own:
            raise HTTPException(status_code=404, detail="ملف الحلاق غير مرتبط بهذا المستخدم")
        return own
    if barber_id is not None and role not in _BARBER_SUPERVISOR_ROLES:
        raise HTTPException(status_code=403, detail="لا يمكنك تصدير أرباح حلاق آخر")
    if barber_id is not None:
        return barber_id
    own = current_user.barber_id or current_user.employee_id
    if not own:
        raise HTTPException(status_code=404, detail="ملف الموظف غير مرتبط بهذا المستخدم")
    return own


@router.get("/barber-earnings/csv", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_barber_earnings_csv(
    period: str = Query(default="month"),
    barber_id: int | None = Query(default=None, ge=1),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    _enforce_export_permission(db, current_user)
    rows = _barber_earnings_rows(
        db,
        barber_id=_barber_earnings_scope(current_user, barber_id),
        period=period,
    )
    log_activity(
        db,
        user_id=current_user.id,
        action="export",
        entity_type="invoice",
        description=f"تصدير الأرباح (CSV) - {len(rows)} صف",
    )
    return _make_csv_response(columns=BARBER_EARNINGS_COLUMNS, rows=rows, base_name="barber_earnings")


@router.get("/barber-earnings/excel", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_barber_earnings_excel(
    period: str = Query(default="month"),
    barber_id: int | None = Query(default=None, ge=1),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    _enforce_export_permission(db, current_user)
    rows = _barber_earnings_rows(
        db,
        barber_id=_barber_earnings_scope(current_user, barber_id),
        period=period,
    )
    log_activity(
        db,
        user_id=current_user.id,
        action="export",
        entity_type="invoice",
        description=f"تصدير الأرباح (Excel) - {len(rows)} صف",
    )
    return _make_excel_response(
        sheet_name="Barber Earnings",
        columns=BARBER_EARNINGS_COLUMNS,
        rows=rows,
        base_name="barber_earnings",
    )


@router.get("/expenses/excel", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_expenses_excel(
    start_date: str | None = Query(default=None),
    end_date: str | None = Query(default=None),
    search: str | None = Query(default=None),
    q: str | None = Query(default=None),
    category: str | None = Query(default=None),
    payment_method: str | None = Query(default=None),
    status: str | None = Query(default=None),
    created_by: int | None = Query(default=None, ge=1),
    columns: str | None = Query(default=None, description="Comma-separated column keys"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    _enforce_export_permission(db, current_user)
    parsed_start = _parse_optional_date(start_date)
    parsed_end = _parse_optional_date(end_date)
    expenses = _query_expenses(
        db,
        search=search,
        q=q,
        category=category,
        payment_method=payment_method,
        status=status,
        created_by=created_by,
        start_date=parsed_start,
        end_date=parsed_end,
    )
    reveal_private = current_user.role in {"owner", "admin"}
    rows = _expense_rows(expenses, reveal_private=reveal_private, columns=columns)
    _guard_export_size(rows, "تقرير المصروفات")
    log_activity(db, user_id=current_user.id, action="export", entity_type="expense", description="تصدير قائمة المصروفات (Excel)")
    return _make_excel_response(
        sheet_name="Expenses",
        columns=_expense_columns_for(columns),
        rows=rows,
        base_name="expenses",
        metadata=_expense_export_metadata(
            current_user,
            expenses,
            columns=columns,
            start_date=parsed_start,
            end_date=parsed_end,
            search=search or q,
            category=category,
            payment_method=payment_method,
            status=status,
            created_by=created_by,
        ),
    )


@router.get("/expenses/csv", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_expenses_csv(
    start_date: str | None = Query(default=None),
    end_date: str | None = Query(default=None),
    search: str | None = Query(default=None),
    q: str | None = Query(default=None),
    category: str | None = Query(default=None),
    payment_method: str | None = Query(default=None),
    status: str | None = Query(default=None),
    created_by: int | None = Query(default=None, ge=1),
    columns: str | None = Query(default=None, description="Comma-separated column keys"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    _enforce_export_permission(db, current_user)
    expenses = _query_expenses(
        db,
        search=search,
        q=q,
        category=category,
        payment_method=payment_method,
        status=status,
        created_by=created_by,
        start_date=_parse_optional_date(start_date),
        end_date=_parse_optional_date(end_date),
    )
    rows = _expense_rows(
        expenses,
        reveal_private=current_user.role in {"owner", "admin"},
        columns=columns,
    )
    _guard_export_size(rows, "تقرير المصروفات")
    log_activity(db, user_id=current_user.id, action="export", entity_type="expense", description="تصدير قائمة المصروفات (CSV)")
    return _make_csv_response(
        columns=_expense_columns_for(columns),
        rows=rows,
        base_name="expenses",
    )


@router.get("/expenses/columns", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def list_expense_export_columns(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    """The export registry, so the UI offers exactly what the API accepts."""
    _enforce_export_permission(db, current_user)
    return [
        {"key": key, "label": EXPENSE_COLUMN_LABELS[key]}
        for key in EXPENSE_COLUMN_KEYS
    ]


@router.get("/expenses/pdf", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_expenses_pdf(
    start_date: str | None = Query(default=None),
    end_date: str | None = Query(default=None),
    search: str | None = Query(default=None),
    q: str | None = Query(default=None),
    category: str | None = Query(default=None),
    payment_method: str | None = Query(default=None),
    status: str | None = Query(default=None),
    created_by: int | None = Query(default=None, ge=1),
    columns: str | None = Query(default=None, description="Comma-separated column keys"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    _enforce_export_permission(db, current_user)
    selected = _selected_expense_columns(columns)
    if len(selected) > 8:
        raise HTTPException(
            status_code=400,
            detail="ملف PDF يستوعب 8 أعمدة كحد أقصى؛ اختر أعمدة أقل أو صدّر Excel.",
        )
    parsed_start = _parse_optional_date(start_date)
    parsed_end = _parse_optional_date(end_date)
    expenses = _query_expenses(
        db,
        search=search,
        q=q,
        category=category,
        payment_method=payment_method,
        status=status,
        created_by=created_by,
        start_date=parsed_start,
        end_date=parsed_end,
    )
    _guard_export_size(expenses, "تقرير المصروفات")
    rows = _expense_rows(
        expenses,
        reveal_private=current_user.role in {"owner", "admin"},
        columns=columns,
    )
    log_activity(db, user_id=current_user.id, action="export", entity_type="expense", description="تصدير قائمة المصروفات (PDF)")
    period = " · ".join(
        part
        for part in (
            f"من {parsed_start.isoformat()}" if parsed_start else None,
            f"إلى {parsed_end.isoformat()}" if parsed_end else None,
        )
        if part
    ) or "كل الفترات"
    pdf_buffer = _build_table_pdf(
        title="كشف المصروفات",
        subtitle=f"{period} · {len(expenses)} سجل",
        columns=_expense_columns_for(columns),
        rows=rows,
    )
    return _make_streaming_response(
        pdf_buffer,
        media_type=PDF_MEDIA_TYPE,
        filename=_build_filename("expenses", "pdf"),
        is_empty=not rows,
    )


@router.get("/expenses/archive/excel", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_expenses_archive_excel(
    start_date: str | None = Query(default=None),
    end_date: str | None = Query(default=None),
    search: str | None = Query(default=None),
    q: str | None = Query(default=None),
    category: str | None = Query(default=None),
    payment_method: str | None = Query(default=None),
    created_by: int | None = Query(default=None, ge=1),
    sort_by: str = Query("date"),
    sort_dir: str = Query("desc"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    _enforce_export_permission(db, current_user)
    expenses = _query_archive_expenses(
        db,
        start_date=_parse_optional_date(start_date),
        end_date=_parse_optional_date(end_date),
        search=search or q,
        category=category,
        payment_method=payment_method,
        created_by=created_by,
        sort_by=sort_by,
        sort_dir=sort_dir,
    )
    _guard_export_size(expenses, "أرشيف المصروفات")
    log_activity(db, user_id=current_user.id, action="export", entity_type="expense", description="تصدير أرشيف المصروفات (Excel)")
    return _make_excel_response(
        sheet_name="ExpensesArchive",
        columns=EXPENSE_COLUMNS,
        rows=_expense_rows(expenses, reveal_private=current_user.role in {"owner", "admin"}),
        base_name="expenses_archive",
    )


@router.get("/expenses/archive/csv", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_expenses_archive_csv(
    start_date: str | None = Query(default=None),
    end_date: str | None = Query(default=None),
    search: str | None = Query(default=None),
    q: str | None = Query(default=None),
    category: str | None = Query(default=None),
    payment_method: str | None = Query(default=None),
    created_by: int | None = Query(default=None, ge=1),
    sort_by: str = Query("date"),
    sort_dir: str = Query("desc"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    _enforce_export_permission(db, current_user)
    expenses = _query_archive_expenses(
        db,
        start_date=_parse_optional_date(start_date),
        end_date=_parse_optional_date(end_date),
        search=search or q,
        category=category,
        payment_method=payment_method,
        created_by=created_by,
        sort_by=sort_by,
        sort_dir=sort_dir,
    )
    _guard_export_size(expenses, "أرشيف المصروفات")
    log_activity(db, user_id=current_user.id, action="export", entity_type="expense", description="تصدير أرشيف المصروفات (CSV)")
    return _make_csv_response(
        columns=EXPENSE_COLUMNS,
        rows=_expense_rows(expenses, reveal_private=current_user.role in {"owner", "admin"}),
        base_name="expenses_archive",
    )


@router.get("/payroll/excel", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_payroll_excel(
    month: str | None = Query(default=None),
    year: str | None = Query(default=None),
    start_year: str | None = Query(default=None),
    end_year: str | None = Query(default=None),
    status: str | None = Query(default=None),
    employee_id: str | None = Query(default=None),
    q: str | None = Query(default=None),
    db: Session = Depends(get_db),
    # Same gate as the payroll page itself: a manager/accountant who can see
    # the screen must not hit a 403 from its export button.
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    suffix = _build_payroll_suffix(month, year)
    records = _query_payroll(
        db,
        month=_parse_optional_int(month),
        year=_parse_optional_int(year),
        status=status,
        employee_id=_parse_optional_int(employee_id),
        start_year=_parse_optional_int(start_year),
        end_year=_parse_optional_int(end_year),
        q=q,
    )
    _guard_export_size(records, "كشف الرواتب")
    rows = _payroll_rows(records)
    log_activity(db, user_id=current_user.id, action="export", entity_type="payroll", description="تصدير كشف الرواتب")
    return _make_excel_response(
        sheet_name="Payroll",
        columns=PAYROLL_COLUMNS,
        rows=rows,
        base_name="payroll",
        suffix=suffix,
    )


@router.get("/payroll/csv", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_payroll_csv(
    month: str | None = Query(default=None),
    year: str | None = Query(default=None),
    start_year: str | None = Query(default=None),
    end_year: str | None = Query(default=None),
    status: str | None = Query(default=None),
    employee_id: str | None = Query(default=None),
    q: str | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    suffix = _build_payroll_suffix(month, year)
    records = _query_payroll(
        db,
        month=_parse_optional_int(month),
        year=_parse_optional_int(year),
        status=status,
        employee_id=_parse_optional_int(employee_id),
        start_year=_parse_optional_int(start_year),
        end_year=_parse_optional_int(end_year),
        q=q,
    )
    _guard_export_size(records, "كشف الرواتب")
    rows = _payroll_rows(records)
    return _make_csv_response(
        columns=PAYROLL_COLUMNS,
        rows=rows,
        base_name="payroll",
        suffix=suffix,
    )


def _parse_export_ids(raw: str | None) -> list[int] | None:
    if not raw or not str(raw).strip():
        return None
    ids = []
    for part in str(raw).split(","):
        part = part.strip()
        if not part:
            continue
        try:
            ids.append(int(part))
        except ValueError:
            raise HTTPException(status_code=400, detail=f"Invalid export record id: {part}")
    return ids or None


def _export_payroll_archive_records(db, *, month, year, start_year, end_year, status, employee_id, q, ids, sort):
    return _query_payroll(
        db,
        month=_parse_optional_int(month),
        year=_parse_optional_int(year),
        status=status,
        employee_id=_parse_optional_int(employee_id),
        start_year=_parse_optional_int(start_year),
        end_year=_parse_optional_int(end_year),
        q=q,
        ids=_parse_export_ids(ids),
        sort=sort,
    )


@router.get("/payroll/archive/excel", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_payroll_archive_excel(
    month: str | None = Query(default=None),
    year: str | None = Query(default=None),
    start_year: str | None = Query(default=None),
    end_year: str | None = Query(default=None),
    status: str | None = Query(default=None),
    employee_id: str | None = Query(default=None),
    q: str | None = Query(default=None),
    columns: str | None = Query(default=None, description="Comma-separated export column keys"),
    ids: str | None = Query(default=None, description="Comma-separated payroll record ids (selection scope)"),
    sort: str | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    suffix = _build_payroll_suffix(month, year)
    column_keys = _resolve_payroll_export_columns(columns)
    records = _export_payroll_archive_records(
        db, month=month, year=year, start_year=start_year, end_year=end_year,
        status=status, employee_id=employee_id, q=q, ids=ids, sort=sort,
    )
    _guard_export_size(records, "كشف الرواتب")
    rows = _payroll_rows(records, column_keys)
    log_activity(db, user_id=current_user.id, action="export", entity_type="payroll", description="تصدير كشف الرواتب")
    return _make_excel_response(
        sheet_name="PayrollArchive",
        columns=[PAYROLL_EXPORT_COLUMNS[key][0] for key in column_keys],
        rows=rows,
        base_name="payroll_archive",
        suffix=suffix,
    )


@router.get("/payroll/archive/csv", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_payroll_archive_csv(
    month: str | None = Query(default=None),
    year: str | None = Query(default=None),
    start_year: str | None = Query(default=None),
    end_year: str | None = Query(default=None),
    status: str | None = Query(default=None),
    employee_id: str | None = Query(default=None),
    q: str | None = Query(default=None),
    columns: str | None = Query(default=None, description="Comma-separated export column keys"),
    ids: str | None = Query(default=None, description="Comma-separated payroll record ids (selection scope)"),
    sort: str | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    suffix = _build_payroll_suffix(month, year)
    column_keys = _resolve_payroll_export_columns(columns)
    records = _export_payroll_archive_records(
        db, month=month, year=year, start_year=start_year, end_year=end_year,
        status=status, employee_id=employee_id, q=q, ids=ids, sort=sort,
    )
    _guard_export_size(records, "كشف الرواتب")
    rows = _payroll_rows(records, column_keys)
    return _make_csv_response(
        columns=[PAYROLL_EXPORT_COLUMNS[key][0] for key in column_keys],
        rows=rows,
        base_name="payroll_archive",
        suffix=suffix,
    )


@router.get("/payroll/transfers", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_payroll_transfers(
    month: str | None = Query(default=None),
    year: str | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    """Bank/InstaPay transfer file for one paid payroll month.

    One row per PAID payslip with the destination account resolved from the
    employee record (wallet number for wallet/InstaPay rails, bank account
    for transfers/cards, blank for cash). `ready` flags rows missing an
    account so the accountant fixes them before uploading to the bank.
    """
    from app.core.clock import salon_now

    now = salon_now()
    period_month = _parse_optional_int(month) or now.month
    period_year = _parse_optional_int(year) or now.year

    pairs = (
        db.query(PayrollRecord, Employee)
        .outerjoin(Employee, Employee.id == PayrollRecord.employee_id)
        .filter(
            PayrollRecord.status == "paid",
            PayrollRecord.period_month == period_month,
            PayrollRecord.period_year == period_year,
        )
        .order_by(PayrollRecord.employee_name_snapshot.asc())
        .all()
    )
    _guard_export_size(pairs, "تحويلات الرواتب")

    rows = []
    for record, employee in pairs:
        method = str(
            record.payment_method
            or (employee.payment_method if employee else None)
            or "cash"
        ).strip().lower()
        wallet_methods = {"instapay", "wallet", "vodafone_cash", "vodafone"}
        bank_methods = {"bank_transfer", "bank", "card", "bank_card", "transfer"}
        if method in wallet_methods:
            account = (employee.wallet_number if employee else None) or ""
        elif method in bank_methods:
            account = (employee.bank_account if employee else None) or ""
        else:
            account = ""
        ready = method == "cash" or bool(str(account).strip())
        rows.append(
            [
                record.employee_name_snapshot or "",
                _safe_float(record.net_salary),
                method,
                account,
                (employee.phone_primary if employee else "") or "",
                "جاهز" if ready else "ناقص بيانات الحساب",
                f"{period_year}-{period_month:02d}",
            ]
        )

    log_activity(
        db,
        user_id=current_user.id,
        action="export",
        entity_type="payroll_transfers",
        description="تصدير ملف تحويلات الرواتب",
    )
    return _make_csv_response(
        columns=["الموظف", "المبلغ", "طريقة الصرف", "الحساب", "الجوال", "جاهز للتحويل", "الفترة"],
        rows=rows,
        base_name="payroll_transfers",
        suffix=f"{period_year}-{period_month:02d}",
    )


@router.get("/services/excel", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_services_excel(
    search: str | None = Query(default=None),
    q: str | None = Query(default=None),
    status: str | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    rows = _service_rows(_query_services(db, search=search, q=q, status=status))
    log_activity(db, user_id=current_user.id, action="export", entity_type="service", description="تصدير قائمة الخدمات (Excel)")
    return _make_excel_response(
        sheet_name="Services",
        columns=SERVICE_COLUMNS,
        rows=rows,
        base_name="services",
    )


@router.get("/products/excel", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_products_excel(
    search: str | None = Query(default=None),
    q: str | None = Query(default=None),
    status: str | None = Query(default=None),
    is_archived: str | None = Query(default=None),
    category: str | None = Query(default=None),
    low_stock: str | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    rows = _product_rows(
        _query_products(
            db,
            search=search,
            q=q,
            status=status,
            is_archived=is_archived,
            category=category,
            low_stock=low_stock,
        )
    )
    log_activity(db, user_id=current_user.id, action="export", entity_type="product", description="تصدير قائمة المنتجات (Excel)")
    return _make_excel_response(
        sheet_name="Products",
        columns=PRODUCT_COLUMNS,
        rows=rows,
        base_name="products",
    )


@router.get("/products/csv", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_products_csv(
    search: str | None = Query(default=None),
    q: str | None = Query(default=None),
    status: str | None = Query(default=None),
    is_archived: str | None = Query(default=None),
    category: str | None = Query(default=None),
    low_stock: str | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    rows = _product_rows(
        _query_products(
            db,
            search=search,
            q=q,
            status=status,
            is_archived=is_archived,
            category=category,
            low_stock=low_stock,
        )
    )
    log_activity(db, user_id=current_user.id, action="export", entity_type="product", description="تصدير قائمة المنتجات (CSV)")
    return _make_csv_response(columns=PRODUCT_COLUMNS, rows=rows, base_name="products")




# Flat label list, the same convention every other export uses. This used to
# be (field, label) tuples, which the CSV/Excel builders never unpacked, so
# the header row of the downloaded file literally contained
# "('id', 'Movement ID')".
INVENTORY_LOG_COLUMNS = [
    "رقم الحركة",
    "التاريخ",
    "النوع",
    "المنتج",
    "التصنيف",
    "الكمية",
    "الوحدة",
    "الرصيد قبل",
    "الرصيد بعد",
    "أنشأه",
    "الملاحظة",
]


def _inventory_logs_query(
    db: Session,
    *,
    type_filter: str | None = None,
    q: str | None = None,
    product_id: int | None = None,
    from_date: str | None = None,
    to_date: str | None = None,
):
    query = (
        db.query(InventoryLog)
        .options(joinedload(InventoryLog.product), joinedload(InventoryLog.created_by_user))
        .order_by(InventoryLog.created_at.desc(), InventoryLog.id.desc())
    )
    if type_filter and type_filter not in {"", "all"}:
        # Keep the export's "remove" scope identical to the archive screen:
        # manual issues plus legacy session deductions.
        if type_filter == "remove":
            query = query.filter(InventoryLog.type.in_(("remove", "auto_from_session")))
        else:
            query = query.filter(InventoryLog.type == type_filter)
    if product_id:
        query = query.filter(InventoryLog.product_id == product_id)
    if q and q.strip():
        term = q.strip()
        s = f"%{term}%"
        or_filters = [
            Product.name.ilike(s),
            InventoryLog.note.ilike(s),
            # Movement number, the same rule the screen's search applies.
            # Without it a search for "123" finds product names but never
            # movement #123 on the export, so the print-out and the screen
            # disagree about what "123" means.
        ]
        try:
            or_filters.append(InventoryLog.id == int(term))
        except ValueError:
            pass
        query = query.join(Product, Product.id == InventoryLog.product_id).filter(
            or_(*or_filters)
        )
    fd = _parse_optional_date(from_date)
    td = _parse_optional_date(to_date)
    # Inventory timestamps are stored in UTC, while the filters are salon
    # calendar days. Reuse the same salon-day windows as the archive screen
    # so the CSV cannot silently include/exclude the day's edge hours.
    if fd or td:
        query = query.filter(
            business_day_window(
                from_day=fd,
                to_day=td,
                fallback_from=salon_day_bounds_utc(fd)[0] if fd else None,
                fallback_to=salon_day_bounds_utc(td)[1] if td else None,
            )
        )
    return query


def _query_inventory_logs(
    db: Session,
    *,
    type_filter: str | None = None,
    q: str | None = None,
    product_id: int | None = None,
    from_date: str | None = None,
    to_date: str | None = None,
):
    query = _inventory_logs_query(
        db,
        type_filter=type_filter,
        q=q,
        product_id=product_id,
        from_date=from_date,
        to_date=to_date,
    )
    total = query.count()
    if total > 50000:
        raise HTTPException(
            status_code=422,
            detail=(
                f"عدد الصفوف ({total}) يتجاوز الحد الأقصى (50000). "
                "قصّر النطاق الزمني ثم أعد التصدير."
            ),
        )
    return query.limit(50000).all()


def _inventory_log_rows(db, logs):
    balances = stock_balances(db, logs)
    rows = []
    for log in logs:
        creator = getattr(log, "created_by_user", None)
        before, after = (
            balances.get((int(log.product_id), int(log.id)), (None, None))
            if log.product_id is not None
            else (None, None)
        )
        rows.append([
            log.id,
            log.created_at.isoformat() if log.created_at else "",
            log.type,
            getattr(log.product, "name", None) or f"Product #{log.product_id}",
            getattr(log.product, "category", None) or "",
            _safe_float(log.change_amount),
            getattr(log.product, "unit", None) or "",
            _safe_float(before),
            _safe_float(after),
            getattr(creator, "full_name", None) or getattr(creator, "username", None) or (f"User #{log.created_by_user_id}" if log.created_by_user_id else "System"),
            _clean_text(log.note),
        ])
    return rows


def _print_head(title: str, lang: str, direction: str) -> str:
    return (
        "<!DOCTYPE html><html lang=\""
        + _html_escape(lang)
        + "\" dir=\""
        + _html_escape(direction)
        + "\"><head><meta charset=\"utf-8\"><title>"
        + _html_escape(title)
        + "</title><style>"
        "@page{margin:12mm}"
        "body{font-family:system-ui,'Segoe UI',Tahoma,sans-serif;font-size:11px;color:#111827}"
        "h1{font-size:17px;margin:0 0 4px}"
        ".meta{color:#6b7280;margin-bottom:10px}"
        "table{width:100%;border-collapse:collapse;font-size:10px}"
        "thead{display:table-header-group}"
        "th,td{border:1px solid #e5e7eb;padding:4px 6px;text-align:start}"
        "th{background:#f3f4f6}"
        "tbody tr:nth-child(even){background:#f9fafb}"
        ".totals{margin-top:10px;font-weight:700}"
        ".sig{display:flex;gap:48px;margin-top:36px}"
        ".sig-line{border-top:1px solid #9ca3af;min-width:180px;padding-top:4px;color:#6b7280}"
        "</style></head><body><h1>"
        + _html_escape(title)
        + "</h1>"
    )


def _print_stream_products(params):
    """Yield the inventory ledger as HTML, 500 rows at a time (no row cap)."""
    labels = (
        {
            "name": "Name", "sku": "SKU", "category": "Category", "stock": "Stock",
            "packs": "Packs", "value": "Value", "status": "Status",
            "stable": "Stable", "low": "Low", "out": "Out", "archived": "Archived",
            "total": "Rows", "totalValue": "Total value",
            "signature": "Signature name", "sign": "Signature",
        }
        if str(params.get("lang") or "ar").startswith("en")
        else {
            "name": "الصنف", "sku": "SKU", "category": "التصنيف", "stock": "الرصيد",
            "packs": "عبوة", "value": "القيمة", "status": "الحالة",
            "stable": "مستقر", "low": "منخفض", "out": "نافد", "archived": "مؤرشف",
            "total": "الإجمالي", "totalValue": "إجمالي القيمة",
            "signature": "اسم المسؤول", "sign": "التوقيع",
        }
    )
    db = SessionLocal()
    try:
        yield _print_head("Inventory ledger" if str(params.get("lang") or "").startswith("en") else "كشف المخزون", str(params.get("lang") or "ar"), str(params.get("dir") or "rtl"))
        if params.get("filter"):
            yield "<div class=\"meta\">" + _html_escape(str(params["filter"])) + "</div>"
        query = db.query(Product).order_by(Product.id.desc())
        q = (params.get("q") or "").strip()
        if q:
            pattern = f"%{q}%"
            query = query.filter(
                or_(
                    Product.name.ilike(pattern),
                    Product.sku.ilike(pattern),
                    Product.category.ilike(pattern),
                    Product.company_name.ilike(pattern),
                )
            )
        if params.get("category"):
            query = query.filter(Product.category == params["category"])
        if params.get("is_archived") is not None:
            query = query.filter(Product.is_archived.is_(bool(params["is_archived"])))
        if params.get("low_stock"):
            query = query.filter(
                Product.is_archived.is_(False),
                Product.quantity <= Product.min_quantity_alert,
            )
        yield (
            "<table><thead><tr>"
            + "".join(
                f"<th>{_html_escape(labels[k])}</th>"
                for k in ("name", "sku", "category", "stock", "packs", "value", "status")
            )
            + "</tr></thead><tbody>"
        )
        count = 0
        total_value = Decimal("0")
        parts: list[str] = []
        for product in query.yield_per(500):
            quantity = Decimal(str(product.quantity or 0))
            weight = Decimal(str(product.weight or 0))
            _, value = _unit_cost_of(
                product.quantity, product.cost_price, product.sell_price, product.weight
            )
            total_value += value
            count += 1
            if product.is_archived:
                status = labels["archived"]
            elif quantity <= 0:
                status = labels["out"]
            elif product.min_quantity_alert is not None and quantity <= Decimal(
                str(product.min_quantity_alert or 0)
            ):
                status = labels["low"]
            else:
                status = labels["stable"]
            packs = (
                f"{float(quantity / weight):,.2f}"
                if weight > 0
                else "—"
            )
            parts.append(
                "<tr><td>"
                + _html_escape(str(product.name or ""))
                + "</td><td>"
                + _html_escape(str(product.sku or ""))
                + "</td><td>"
                + _html_escape(str(product.category or ""))
                + "</td><td>"
                + f"{float(quantity):,.2f} {_html_escape(str(product.unit or ''))}"
                + "</td><td>"
                + packs
                + "</td><td>"
                + f"{float(value):,.2f}"
                + "</td><td>"
                + _html_escape(status)
                + "</td></tr>"
            )
            if len(parts) >= 500:
                yield "".join(parts)
                parts = []
        if parts:
            yield "".join(parts)
        yield (
            "</tbody></table><div class=\"totals\">"
            + _html_escape(labels["total"]) + ": " + f"{count:,}"
            + " · " + _html_escape(labels["totalValue"]) + ": " + f"{float(total_value):,.2f}"
            + "</div><div class=\"sig\"><div class=\"sig-line\">"
            + _html_escape(labels["signature"])
            + "</div><div class=\"sig-line\">"
            + _html_escape(labels["sign"])
            + "</div></div></body></html>"
        )
    finally:
        db.close()


def _print_stream_logs(params):
    """Yield the movement archive as HTML, 500 rows at a time (no row cap)."""
    is_en = str(params.get("lang") or "ar").startswith("en")
    labels = (
        {
            "movement": "Movement", "date": "Date", "type": "Type", "product": "Product",
            "change": "Change", "balance": "Balance", "user": "User", "note": "Note",
            "add": "Supply", "remove": "Issue", "adjust": "Adjustment",
            "auto": "Auto-issued", "system": "System",
            "total": "Total", "signature": "Reviewed by", "sign": "Signature",
        }
        if is_en
        else {
            "movement": "الحركة", "date": "التاريخ", "type": "النوع", "product": "الصنف",
            "change": "التغيير", "balance": "الرصيد", "user": "بواسطة", "note": "الملاحظة",
            "add": "توريد", "remove": "صرف", "adjust": "تعديل",
            "auto": "صرف تلقائي من جلسة", "system": "النظام",
            "total": "الإجمالي", "signature": "اسم المراجع", "sign": "التوقيع",
        }
    )

    def type_label(log) -> str:
        if log.type == "add":
            return labels["add"]
        if log.type == "auto_from_session" or getattr(log, "source_type", None) == "session":
            return labels["auto"]
        if log.type == "remove":
            return labels["remove"]
        return labels["adjust"]

    db = SessionLocal()
    try:
        yield _print_head(
            "Inventory movements report" if is_en else "تقرير حركات المخزون",
            str(params.get("lang") or "ar"),
            str(params.get("dir") or "rtl"),
        )
        if params.get("filter"):
            yield "<div class=\"meta\">" + _html_escape(str(params["filter"])) + "</div>"
        query = _inventory_logs_query(
            db,
            type_filter=params.get("type"),
            q=params.get("q"),
            product_id=params.get("product_id"),
            from_date=params.get("from_date"),
            to_date=params.get("to_date"),
        )
        yield (
            "<table><thead><tr>"
            + "".join(
                f"<th>{_html_escape(labels[k])}</th>"
                for k in ("movement", "date", "type", "product", "change", "balance", "user", "note")
            )
            + "</tr></thead><tbody>"
        )
        count = 0
        chunk: list = []

        def flush(rows):
            balances = stock_balances(db, rows)
            out = []
            for log in rows:
                creator = getattr(log, "created_by_user", None)
                creator_name = (
                    (getattr(creator, "full_name", None) or getattr(creator, "username", None))
                    if creator is not None
                    else None
                ) or (f"User #{log.created_by_user_id}" if log.created_by_user_id else labels["system"])
                before, after = balances.get(
                    (int(log.product_id), int(log.id)), (None, None)
                ) if log.product_id is not None else (None, None)
                balance = (
                    f"{float(before):,.2f} -> {float(after):,.2f}"
                    if before is not None and after is not None
                    else "—"
                )
                date_text = (
                    log.created_at.strftime("%Y-%m-%d %H:%M")
                    if isinstance(log.created_at, datetime)
                    else str(log.created_at or "")
                )
                out.append(
                    "<tr><td>#" + str(log.id) + "</td><td>" + _html_escape(date_text)
                    + "</td><td>" + _html_escape(type_label(log))
                    + "</td><td>" + _html_escape(str(getattr(log.product, "name", None) or f"#{log.product_id}"))
                    + "</td><td>" + f"{float(log.change_amount or 0):,.2f}"
                    + "</td><td>" + balance
                    + "</td><td>" + _html_escape(str(creator_name))
                    + "</td><td>" + _html_escape(str(log.note or "")) + "</td></tr>"
                )
            return "".join(out)

        for log in query.yield_per(500):
            chunk.append(log)
            count += 1
            if len(chunk) >= 500:
                yield flush(chunk)
                chunk = []
        if chunk:
            yield flush(chunk)
        yield (
            "</tbody></table><div class=\"totals\">"
            + _html_escape(labels["total"]) + ": " + f"{count:,}"
            + "</div><div class=\"sig\"><div class=\"sig-line\">"
            + _html_escape(labels["signature"])
            + "</div><div class=\"sig-line\">"
            + _html_escape(labels["sign"])
            + "</div></div></body></html>"
        )
    finally:
        db.close()


@router.get("/inventory-print", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def print_inventory_ledger(
    q: str | None = Query(default=None),
    category: str | None = Query(default=None),
    is_archived: bool | None = Query(default=None),
    low_stock: bool = Query(default=False),
    lang: str = Query(default="ar"),
    dir: str = Query(default="rtl"),
    filter: str | None = Query(default=None),
    current_user: User = Depends(require_cashier_manager_owner),
):
    """Printable inventory ledger generated server-side as streamed HTML (no row cap)."""
    return StreamingResponse(
        _print_stream_products(
            {
                "q": q,
                "category": category,
                "is_archived": is_archived,
                "low_stock": low_stock,
                "lang": lang,
                "dir": dir,
                "filter": filter,
            }
        ),
        media_type="text/html; charset=utf-8",
        headers={"Cache-Control": "no-store"},
    )


@router.get("/inventory-logs-print", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def print_inventory_logs(
    type: str | None = Query(default=None),
    q: str | None = Query(default=None),
    product_id: int | None = Query(default=None),
    from_date: str | None = Query(default=None),
    to_date: str | None = Query(default=None),
    lang: str = Query(default="ar"),
    dir: str = Query(default="rtl"),
    filter: str | None = Query(default=None),
    current_user: User = Depends(require_cashier_manager_owner),
):
    """Printable movement archive generated server-side as streamed HTML (no row cap)."""
    return StreamingResponse(
        _print_stream_logs(
            {
                "type": type,
                "q": q,
                "product_id": product_id,
                "from_date": from_date,
                "to_date": to_date,
                "lang": lang,
                "dir": dir,
                "filter": filter,
            }
        ),
        media_type="text/html; charset=utf-8",
        headers={"Cache-Control": "no-store"},
    )


@router.get("/inventory-logs/excel", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_inventory_logs_excel(
    type: str | None = Query(default=None),
    q: str | None = Query(default=None),
    product_id: int | None = Query(default=None),
    from_date: str | None = Query(default=None),
    to_date: str | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    logs = _query_inventory_logs(db, type_filter=type, q=q, product_id=product_id, from_date=from_date, to_date=to_date)
    log_activity(db, user_id=current_user.id, action="export", entity_type="inventory_log", description="Export inventory logs (Excel)")
    return _make_excel_response(sheet_name="InventoryLogs", columns=INVENTORY_LOG_COLUMNS, rows=_inventory_log_rows(db, logs), base_name="inventory_logs")


@router.get("/inventory-logs/csv", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_inventory_logs_csv(
    type: str | None = Query(default=None),
    q: str | None = Query(default=None),
    product_id: int | None = Query(default=None),
    from_date: str | None = Query(default=None),
    to_date: str | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    logs = _query_inventory_logs(db, type_filter=type, q=q, product_id=product_id, from_date=from_date, to_date=to_date)
    log_activity(db, user_id=current_user.id, action="export", entity_type="inventory_log", description="Export inventory logs (CSV)")
    return _make_csv_response(columns=INVENTORY_LOG_COLUMNS, rows=_inventory_log_rows(db, logs), base_name="inventory_logs")


@router.get("/reports/revenue/excel", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_revenue_report_excel(
    start_date: str | None = Query(default=None),
    end_date: str | None = Query(default=None),
    period: str | None = Query(default="week"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    rows, period_label = _revenue_rows(
        db,
        period=period,
        start_date=_parse_optional_date(start_date),
        end_date=_parse_optional_date(end_date),
    )
    suffix = _report_suffix(
        _parse_optional_date(start_date),
        _parse_optional_date(end_date),
        period_label,
    )
    return _make_excel_response(
        sheet_name="RevenueReport",
        columns=REVENUE_COLUMNS,
        rows=rows,
        base_name=f"financial_report_{period_label}",
        suffix=suffix,
    )


@router.get("/reports/revenue/pdf", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_revenue_report_pdf(
    start_date: str | None = Query(default=None),
    end_date: str | None = Query(default=None),
    period: str | None = Query(default="week"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    parsed_start = _parse_optional_date(start_date)
    parsed_end = _parse_optional_date(end_date)
    rows, period_label = _revenue_rows(
        db,
        period=period,
        start_date=parsed_start,
        end_date=parsed_end,
    )
    suffix = _report_suffix(parsed_start, parsed_end, period_label)
    pdf_buffer = _build_table_pdf(
        title="تقرير الإيرادات",
        subtitle=f"Revenue Report - {suffix}",
        columns=REVENUE_COLUMNS,
        rows=rows,
    )
    return _make_streaming_response(
        pdf_buffer,
        media_type=PDF_MEDIA_TYPE,
        filename=_build_filename(f"financial_report_{period_label}", "pdf", suffix),
        is_empty=not rows,
    )


@router.get("/reports/daily/pdf", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_daily_report_pdf(
    start_date: str | None = Query(default=None),
    end_date: str | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    parsed_start = _parse_optional_date(start_date) or salon_now().date()
    parsed_end = _parse_optional_date(end_date) or parsed_start
    rows, _ = _revenue_rows(
        db,
        period="daily",
        start_date=parsed_start,
        end_date=parsed_end,
    )
    suffix = _report_suffix(parsed_start, parsed_end, "daily")
    pdf_buffer = _build_table_pdf(
        title="التقرير اليومي",
        subtitle=f"Daily Report - {suffix}",
        columns=REVENUE_COLUMNS,
        rows=rows,
    )
    return _make_streaming_response(
        pdf_buffer,
        media_type=PDF_MEDIA_TYPE,
        filename=_build_filename("daily_report", "pdf", suffix),
        is_empty=not rows,
    )


_TX_LABELS_AR = {
    "invoicePayment": "تحصيلات فواتير",
    "expensePayment": "مصروفات",
    "payrollPayment": "رواتب",
    "salaryAdvance": "سلف موظفين",
    "manualDeposit": "إيداع مالك",
    "manualWithdraw": "سحب مالك",
    "openingBalance": "رصيد افتتاحي",
    "settlement": "تسوية درج",
    "supplierPayment": "دفعات موردين",
    "rent": "إيجار",
    "utilities": "مرافق",
    "other": "أخرى",
}
_METHOD_LABELS_AR = {
    "cash": "نقدي",
    "card": "بطاقة بنكية",
    "visa": "فيزا",
    "mastercard": "ماستركارد",
    "wallet": "محفظة إلكترونية",
    "vodafoneCash": "فودافون كاش",
    "orangeMoney": "أورانج موني",
    "instapay": "إنستا باي",
    "bankTransfer": "تحويل بنكي",
    "nonCash": "غير نقدي",
    "other": "أخرى",
}


def _op_label(key: str | None, mapping: dict) -> str:
    suffix = str(key or "").rsplit(".", 1)[-1]
    return mapping.get(suffix, suffix or "أخرى")


def _operational_report_for_export(db: Session, start_date, end_date):
    from app.services.operational_report import OperationalRangeTooLarge, build_operational_report

    try:
        report = build_operational_report(
            db,
            start_date,
            end_date,
            compare=False,
            ledger_limit=FINANCIAL_EXPORT_MAX_ROWS,
        )
    except OperationalRangeTooLarge as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    cash = report.get("cash") or {}
    if int(cash.get("total") or 0) > FINANCIAL_EXPORT_MAX_ROWS:
        raise HTTPException(
            status_code=422,
            detail=(
                f"سجل الحركات ({cash.get('total')}) أكبر من حد التصدير "
                f"({FINANCIAL_EXPORT_MAX_ROWS}). قصّر فترة التقرير ثم أعد التصدير."
            ),
        )
    return report


def _operational_summary_rows(report) -> list[list]:
    cash = report.get("cash") or {}
    invoices = report.get("invoices") or {}
    appointments = report.get("appointments") or {}
    banking = lambda section, key: (section.get(key) if section else "غير متاح")  # noqa: E731
    return [
        ["الفترة من", report["range"]["from"]],
        ["الفترة إلى", report["range"]["to"]],
        ["التحصيلات التشغيلية", banking(cash, "income")],
        ["المصروفات التشغيلية", banking(cash, "expenses")],
        ["صافي التدفق النقدي", banking(cash, "net")],
        ["إيداعات المالك (ليست إيرادًا)", banking(cash, "owner_deposits")],
        ["سحوبات المالك", banking(cash, "owner_withdrawals")],
        ["صافي مبيعات الفواتير", banking(invoices, "revenue")],
        ["عدد الفواتير", banking(invoices, "count")],
        ["متوسط الفاتورة", banking(invoices, "avg_ticket")],
        ["العملاء الفريدون", banking(invoices, "customers")],
        ["الخدمات المنفذة", banking(invoices, "services")],
        ["إيراد المنتجات", banking(invoices, "product_revenue")],
        ["إيراد غير منسوب لموظف", banking(invoices, "unattributed_revenue")],
        ["فواتير ملغاة (غير محسوبة)", banking(invoices, "voided")],
        ["المواعيد المحجوزة", banking(appointments, "booked")],
        ["المواعيد المنجزة", banking(appointments, "completed")],
        ["نسبة الإتمام %", banking(appointments, "completion_pct")],
    ]


def _add_export_sheet(workbook, title: str, columns: list[str], rows: list[list], *, first: bool = False):
    worksheet = workbook.active if first else workbook.create_sheet()
    worksheet.title = title[:31]
    worksheet.sheet_view.rightToLeft = True
    worksheet.freeze_panes = "A2"
    header_fill = PatternFill("solid", fgColor="0EA5E9")
    header_font = Font(bold=True, color="FFFFFF")
    right_align = Alignment(horizontal="right", vertical="center")
    worksheet.append(columns)
    for index in range(1, len(columns) + 1):
        cell = worksheet.cell(row=1, column=index)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = right_align
    for row in rows:
        worksheet.append([_spreadsheet_safe(value) for value in row])
    for row in worksheet.iter_rows(min_row=2):
        for cell in row:
            cell.alignment = right_align
            if isinstance(cell.value, float):
                cell.number_format = "#,##0.00"
    if rows:
        worksheet.auto_filter.ref = worksheet.dimensions
    for column_cells in worksheet.columns:
        max_length = 0
        column_letter = column_cells[0].column_letter
        for cell in column_cells:
            value = "" if cell.value is None else str(cell.value)
            max_length = max(max_length, len(value))
        worksheet.column_dimensions[column_letter].width = min(max(max_length + 3, 14), 34)
    return worksheet


def _build_operational_workbook(report) -> BytesIO:
    workbook = Workbook()
    cash = report.get("cash") or {}
    invoices = report.get("invoices") or {}
    appointments = report.get("appointments") or {}

    _add_export_sheet(workbook, "الملخص التنفيذي", ["البند", "القيمة"], _operational_summary_rows(report), first=True)
    _add_export_sheet(
        workbook, "التدفق اليومي", ["التاريخ", "الدخل", "المصروفات", "الصافي"],
        [[d["date"], d["income"], d["expenses"], d["net"]] for d in cash.get("timeline", [])],
    )
    _add_export_sheet(
        workbook, "الموظفون", ["الموظف", "الخدمات", "الفواتير", "المبيعات", "العمولة", "متوسط الفاتورة"],
        [
            [s["name"], s["services"], s["invoices"], s["revenue"], s["commission"], s["avg_ticket"]]
            for s in invoices.get("staff_ranking", [])
        ],
    )
    _add_export_sheet(
        workbook, "الخدمات", ["الخدمة", "العدد", "الإيراد"],
        [[s["name"], s["count"], s["revenue"]] for s in invoices.get("service_ranking", [])],
    )
    _add_export_sheet(
        workbook, "المصروفات", ["البند", "المبلغ"],
        [[_op_label(c["label_key"], _TX_LABELS_AR), c["value"]] for c in cash.get("categories", [])],
    )
    _add_export_sheet(
        workbook, "طرق التحصيل", ["طريقة التحصيل", "المبلغ"],
        [[_op_label(m["label_key"], _METHOD_LABELS_AR), m["value"]] for m in cash.get("methods", [])],
    )
    _add_export_sheet(
        workbook, "حالات المواعيد", ["الحالة", "العدد"],
        [[a["status"], a["count"]] for a in appointments.get("by_status", [])],
    )
    _add_export_sheet(
        workbook, "الطلب بالساعة", ["الساعة", "العدد"],
        [[h["hour"], h["count"]] for h in appointments.get("by_hour", [])],
    )
    _add_export_sheet(
        workbook, "سجل الحركات",
        ["التاريخ", "الوقت", "البيان", "النوع", "الاتجاه", "طريقة الدفع", "المبلغ", "المرجع", "ملغي"],
        [
            [
                r["date"], r["time"], r["note"], _op_label(r["type_label_key"], _TX_LABELS_AR),
                "وارد" if r["direction"] == "in" else "صادر",
                _op_label(r["method_label_key"], _METHOD_LABELS_AR),
                r["amount"], r["reference_no"], "نعم" if r["voided"] else "لا",
            ]
            for r in cash.get("rows", [])
        ],
    )
    output = BytesIO()
    workbook.save(output)
    output.seek(0)
    return output


def _build_operational_pdf(report) -> BytesIO:
    font_name = ensure_pdf_font()
    output = BytesIO()
    page_width, page_height = A4
    pdf = canvas.Canvas(output, pagesize=A4)
    left, right = 15 * mm, 195 * mm

    def draw_table(current_y: float, title: str, columns: list[str], rows: list[list]) -> float:
        if current_y < 45 * mm:
            pdf.showPage()
            current_y = page_height - 20 * mm
        pdf.setFont(font_name, 13)
        pdf.drawRightString(page_width - 18 * mm, current_y, fix_arabic(title))
        current_y -= 8 * mm
        column_count = max(len(columns), 1)
        step = (right - left) / column_count
        x_positions = [right - index * step for index in range(column_count)]
        max_chars = max(6, int(step / mm / 2.1))

        def draw_header(y: float) -> float:
            pdf.setFont(font_name, 10)
            for label, x_pos in zip(columns, x_positions):
                pdf.drawRightString(x_pos, y, fix_arabic(str(label)[:max_chars]))
            y -= 4 * mm
            pdf.line(left, y, right, y)
            return y - 7 * mm

        current_y = draw_header(current_y)
        pdf.setFont(font_name, 9)
        if not rows:
            pdf.drawRightString(page_width - 18 * mm, current_y, fix_arabic("لا توجد بيانات في هذا القسم"))
            return current_y - 10 * mm
        for row in rows:
            if current_y < 25 * mm:
                pdf.showPage()
                current_y = page_height - 20 * mm
                current_y = draw_header(current_y)
                pdf.setFont(font_name, 9)
            for value, x_pos in zip([str(v) for v in row], x_positions):
                pdf.drawRightString(x_pos, current_y, fix_arabic(value[:max_chars]))
            current_y -= 6 * mm
        return current_y - 8 * mm

    pdf.setFont(font_name, 16)
    pdf.drawRightString(page_width - 18 * mm, page_height - 18 * mm, fix_arabic("التقرير التشغيلي"))
    pdf.setFont(font_name, 10)
    pdf.drawRightString(
        page_width - 18 * mm,
        page_height - 26 * mm,
        fix_arabic(f"{report['range']['from']} — {report['range']['to']}"),
    )
    y = page_height - 38 * mm
    y = draw_table(y, "الملخص التنفيذي", ["البند", "القيمة"], _operational_summary_rows(report))

    cash = report.get("cash") or {}
    invoices = report.get("invoices") or {}
    appointments = report.get("appointments") or {}
    y = draw_table(
        y, "التدفق النقدي اليومي", ["التاريخ", "الدخل", "المصروفات", "الصافي"],
        [[d["date"], d["income"], d["expenses"], d["net"]] for d in cash.get("timeline", [])],
    )
    y = draw_table(
        y, "الموظفون", ["الموظف", "الخدمات", "الفواتير", "المبيعات", "العمولة"],
        [
            [s["name"], s["services"], s["invoices"], s["revenue"], s["commission"]]
            for s in invoices.get("staff_ranking", [])[:50]
        ],
    )
    y = draw_table(
        y, "المصروفات التشغيلية", ["البند", "المبلغ"],
        [[_op_label(c["label_key"], _TX_LABELS_AR), c["value"]] for c in cash.get("categories", [])],
    )
    y = draw_table(
        y, "طرق التحصيل", ["طريقة التحصيل", "المبلغ"],
        [[_op_label(m["label_key"], _METHOD_LABELS_AR), m["value"]] for m in cash.get("methods", [])],
    )
    draw_table(
        y, "المواعيد", ["الحالة", "العدد"],
        [[a["status"], a["count"]] for a in appointments.get("by_status", [])],
    )
    pdf.save()
    output.seek(0)
    return output


@router.get("/reports/operational/excel", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_operational_report_excel(
    from_date: str | None = Query(default=None),
    to_date: str | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    report = _operational_report_for_export(
        db, _parse_optional_date(from_date), _parse_optional_date(to_date)
    )
    log_activity(db, user_id=current_user.id, action="export", entity_type="operational_report", description="Operational report Excel")
    suffix = f"{report['range']['from']}_{report['range']['to']}"
    return _make_streaming_response(
        _build_operational_workbook(report),
        media_type=EXCEL_MEDIA_TYPE,
        filename=_build_filename("operational_report", "xlsx", suffix),
        is_empty=not (report.get("cash") or {}).get("rows"),
    )


@router.get("/reports/operational/pdf", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_operational_report_pdf(
    from_date: str | None = Query(default=None),
    to_date: str | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    report = _operational_report_for_export(
        db, _parse_optional_date(from_date), _parse_optional_date(to_date)
    )
    log_activity(db, user_id=current_user.id, action="export", entity_type="operational_report", description="Operational report PDF")
    suffix = f"{report['range']['from']}_{report['range']['to']}"
    return _make_streaming_response(
        _build_operational_pdf(report),
        media_type=PDF_MEDIA_TYPE,
        filename=_build_filename("operational_report", "pdf", suffix),
        is_empty=not (report.get("cash") or {}).get("rows"),
    )


def _strategic_growth_pdf_buffer(
    db: Session, parsed_start: date, parsed_end: date
) -> BytesIO:
    """Strategic-growth PDF bytes — shared by the endpoint and the ZIP bundle."""
    settings = db.query(BusinessSettings).first()
    salon_name = settings.salon_name if settings else "SalonPro"
    
    # 1. Financial Stats — the same scope the page reads. Drafts and voided
    # invoices never earned money, so they must not inflate an exported report.
    window_start = salon_day_bounds_utc(parsed_start)[0]
    window_end = salon_day_bounds_utc(parsed_end)[1]
    invoices = invoice_scope(
        db.query(
            Invoice.total_amount,
            Invoice.discount_amount,
        ),
        window_start,
        window_end,
    ).all()

    total_revenue = sum(_safe_float(row.total_amount) for row in invoices)
    total_discount = sum(_safe_float(row.discount_amount) for row in invoices)
    invoice_count = len(invoices)
    avg_ticket = total_revenue / invoice_count if invoice_count > 0 else 0.0

    # 2. Top Services
    top_services = invoice_scope(
        db.query(
            InvoiceItem.service_name,
            func.count(InvoiceItem.id).label('count'),
            func.coalesce(func.sum(InvoiceItem.total_price), 0).label('revenue'),
        ).join(Invoice, Invoice.id == InvoiceItem.invoice_id).outerjoin(
            Appointment, Invoice.appointment_id == Appointment.id
        ),
        window_start,
        window_end,
    ).filter(
        or_(Appointment.status != "cancelled", Appointment.id.is_(None)),
        InvoiceItem.service_id.isnot(None),
    ).group_by(InvoiceItem.service_name).order_by(func.count(InvoiceItem.id).desc()).limit(5).all()

    # 3. Team Performance
    team_perf = invoice_scope(
        db.query(
            Employee.full_name,
            func.count(Invoice.id).label('count'),
            func.coalesce(func.sum(Invoice.total_amount), 0).label('revenue'),
        ).join(Invoice, Invoice.barber_id == Employee.id).outerjoin(
            Appointment, Invoice.appointment_id == Appointment.id
        ),
        window_start,
        window_end,
    ).filter(
        or_(Appointment.status != "cancelled", Appointment.id.is_(None))
    ).group_by(Employee.id, Employee.full_name).order_by(func.sum(Invoice.total_amount).desc()).all()

    # Build PDF
    font_name = ensure_pdf_font()
    output = BytesIO()
    page_width, page_height = A4
    pdf = canvas.Canvas(output, pagesize=A4)
    
    def draw_header():
        pdf.setFillColorRGB(0.05, 0.05, 0.2) # Deep indigo
        pdf.rect(0, page_height - 40*mm, page_width, 40*mm, fill=1, stroke=0)
        pdf.setFillColorRGB(1, 1, 1)
        pdf.setFont(font_name, 22)
        pdf.drawRightString(page_width - 20*mm, page_height - 20*mm, fix_arabic(f"تقرير النمو الاستراتيجي - {salon_name}"))
        pdf.setFont(font_name, 10)
        pdf.drawRightString(page_width - 20*mm, page_height - 30*mm, fix_arabic(f"الفترة: {parsed_start} إلى {parsed_end}"))
    
    draw_header()
    y = page_height - 55*mm
    
    # Section 1: KPIs
    pdf.setFillColorRGB(0, 0, 0)
    pdf.setFont(font_name, 16)
    pdf.drawRightString(page_width - 20*mm, y, fix_arabic("ملخص الأداء المالي"))
    y -= 10*mm
    
    pdf.setFont(font_name, 12)
    stats = [
        (f"إجمالي الإيرادات: {_safe_float(total_revenue):,.2f} ج.م", f"عدد الفواتير: {invoice_count}"),
        (f"متوسط قيمة الفاتورة: {_safe_float(avg_ticket):,.2f} ج.م", f"إجمالي الخصومات: {_safe_float(total_discount):,.2f} ج.م")
    ]
    for left, right in stats:
        pdf.drawRightString(page_width - 25*mm, y, fix_arabic(left))
        pdf.drawRightString(page_width - 110*mm, y, fix_arabic(right))
        y -= 8*mm
        
    y -= 10*mm
    pdf.line(20*mm, y, page_width - 20*mm, y)
    y -= 10*mm
    
    # Section 2: Services
    pdf.setFont(font_name, 16)
    pdf.drawRightString(page_width - 20*mm, y, fix_arabic("الخدمات الأكثر طلباً"))
    y -= 10*mm
    pdf.setFont(font_name, 11)
    for s in top_services:
        text = f"{s.service_name or 'N/A'}: {s.count} عملية (صافي: {_safe_float(s.revenue):,.2f} ج.م)"
        pdf.drawRightString(page_width - 25*mm, y, fix_arabic(text))
        y -= 7*mm
        
    y -= 10*mm
    pdf.setFont(font_name, 16)
    pdf.drawRightString(page_width - 20*mm, y, fix_arabic("أداء فريق العمل"))
    y -= 10*mm
    pdf.setFont(font_name, 11)
    for p in team_perf:
        text = f"{p.full_name or 'N/A'}: {p.count} عملية (إجمالي مبيعات: {_safe_float(p.revenue):,.2f} ج.م)"
        pdf.drawRightString(page_width - 25*mm, y, fix_arabic(text))
        y -= 7*mm

    pdf.setFont(font_name, 8)
    pdf.drawCentredString(page_width/2, 15*mm, fix_arabic("تم توليد هذا التقرير التنفيذي بواسطة نظام الذكاء الاصطناعي للإدارة"))
    
    pdf.save()
    output.seek(0)
    return output


@router.get("/reports/strategic-growth/pdf", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_strategic_growth_report_pdf(
    start_date: str | None = Query(default=None),
    end_date: str | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner),
):
    parsed_start = _parse_optional_date(start_date) or (salon_now().date() - timedelta(days=30))
    parsed_end = _parse_optional_date(end_date) or salon_now().date()
    return _make_streaming_response(
        _strategic_growth_pdf_buffer(db, parsed_start, parsed_end),
        media_type=PDF_MEDIA_TYPE,
        filename=_build_filename("strategic_growth_audit", "pdf"),
    )


BEST_PRODUCTS_COLUMNS = [
    "الصنف / الخدمة",
    "النوع",
    "الكمية المباعة",
    "إجمالي الإيراد",
    "متوسط السعر",
]


def _best_products_rows(db: Session, *, start_date: date | None, end_date: date | None) -> tuple[list[list], str]:
    effective_start, effective_end, period_label = _revenue_date_window(None, start_date, end_date)
    q = (
        db.query(
            InvoiceItem.service_name.label("name"),
            InvoiceItem.service_id.label("service_id"),
            InvoiceItem.product_id.label("product_id"),
            func.coalesce(func.sum(InvoiceItem.quantity), 0).label("qty"),
            func.coalesce(func.sum(InvoiceItem.total_price), 0).label("revenue"),
        )
        .join(Invoice, Invoice.id == InvoiceItem.invoice_id)
        .outerjoin(Appointment, Appointment.id == Invoice.appointment_id)
    )
    if effective_start:
        q = q.filter(Invoice.created_at >= salon_day_bounds_utc(effective_start)[0])
    if effective_end:
        q = q.filter(Invoice.created_at <= salon_day_bounds_utc(effective_end)[1])
    q = q.filter(or_(Appointment.status != "cancelled", Appointment.id.is_(None)))
    q = q.group_by(InvoiceItem.service_name, InvoiceItem.service_id, InvoiceItem.product_id)
    q = q.order_by(func.coalesce(func.sum(InvoiceItem.total_price), 0).desc())
    rows = []
    for r in q.all():
        qty = _safe_float(r.qty)
        revenue = _safe_float(r.revenue)
        avg = (revenue / qty) if qty > 0 else 0.0
        item_type = "خدمة" if r.service_id else ("منتج" if r.product_id else "صنف")
        rows.append([
            _clean_text(r.name) or "—",
            item_type,
            qty,
            revenue,
            avg,
        ])
    _guard_export_size(rows, "تقرير أفضل المنتجات")
    suffix = _report_suffix(effective_start, effective_end, period_label)
    return rows, suffix


@router.get("/reports/best-products/excel", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_best_products_excel(
    start_date: str | None = Query(default=None),
    end_date: str | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    parsed_start = _parse_optional_date(start_date)
    parsed_end = _parse_optional_date(end_date)
    rows, suffix = _best_products_rows(db, start_date=parsed_start, end_date=parsed_end)
    return _make_excel_response(
        sheet_name="BestProducts",
        columns=BEST_PRODUCTS_COLUMNS,
        rows=rows,
        base_name="best_products_report",
        suffix=suffix,
    )


@router.get("/reports/best-products/pdf", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_best_products_pdf(
    start_date: str | None = Query(default=None),
    end_date: str | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    parsed_start = _parse_optional_date(start_date)
    parsed_end = _parse_optional_date(end_date)
    rows, suffix = _best_products_rows(db, start_date=parsed_start, end_date=parsed_end)
    pdf_buffer = _build_table_pdf(
        title="تقرير أفضل المنتجات والخدمات",
        subtitle=f"Best Products Report - {suffix}",
        columns=BEST_PRODUCTS_COLUMNS,
        rows=rows,
    )
    return _make_streaming_response(
        pdf_buffer,
        media_type=PDF_MEDIA_TYPE,
        filename=_build_filename("best_products_report", "pdf", suffix),
        is_empty=not rows,
    )


def _expenses_report_rows(
    db: Session,
    *,
    start_date: date | None,
    end_date: date | None,
    search: str | None = None,
    category: str | None = None,
    payment_method: str | None = None,
    status: str | None = None,
    created_by: int | None = None,
    reveal_private: bool = False,
) -> tuple[list[list], str]:
    effective_start, effective_end, period_label = _revenue_date_window(None, start_date, end_date)
    expenses = _query_expenses(
        db,
        search=search,
        q=None,
        category=category,
        payment_method=payment_method,
        status=status,
        created_by=created_by,
        start_date=effective_start,
        end_date=effective_end,
    )
    rows = _expense_rows(expenses, reveal_private=reveal_private)
    _guard_export_size(rows, "تقرير المصروفات")
    suffix = _report_suffix(effective_start, effective_end, period_label)
    return rows, suffix


@router.get("/reports/expenses/excel", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_expenses_report_excel(
    start_date: str | None = Query(default=None),
    end_date: str | None = Query(default=None),
    search: str | None = Query(default=None),
    category: str | None = Query(default=None),
    payment_method: str | None = Query(default=None),
    status: str | None = Query(default=None),
    created_by: int | None = Query(default=None, ge=1),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    _enforce_export_permission(db, current_user)
    parsed_start = _parse_optional_date(start_date)
    parsed_end = _parse_optional_date(end_date)
    rows, suffix = _expenses_report_rows(
        db,
        start_date=parsed_start,
        end_date=parsed_end,
        search=search,
        category=category,
        payment_method=payment_method,
        status=status,
        created_by=created_by,
        reveal_private=current_user.role in {"owner", "admin"},
    )
    log_activity(db, user_id=current_user.id, action="export", entity_type="expense", description="تصدير تقرير المصروفات (Excel)")
    return _make_excel_response(
        sheet_name="ExpensesReport",
        columns=EXPENSE_COLUMNS,
        rows=rows,
        base_name="expenses_report",
        suffix=suffix,
    )


@router.get("/reports/expenses/pdf", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_expenses_report_pdf(
    start_date: str | None = Query(default=None),
    end_date: str | None = Query(default=None),
    search: str | None = Query(default=None),
    category: str | None = Query(default=None),
    payment_method: str | None = Query(default=None),
    status: str | None = Query(default=None),
    created_by: int | None = Query(default=None, ge=1),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    _enforce_export_permission(db, current_user)
    parsed_start = _parse_optional_date(start_date)
    parsed_end = _parse_optional_date(end_date)
    rows, suffix = _expenses_report_rows(
        db,
        start_date=parsed_start,
        end_date=parsed_end,
        search=search,
        category=category,
        payment_method=payment_method,
        status=status,
        created_by=created_by,
        reveal_private=current_user.role in {"owner", "admin"},
    )
    log_activity(db, user_id=current_user.id, action="export", entity_type="expense", description="تصدير تقرير المصروفات (PDF)")
    pdf_buffer = _build_table_pdf(
        title="تقرير المصروفات التفصيلي",
        subtitle=f"Expenses Report - {suffix}",
        columns=EXPENSE_PDF_COLUMNS,
        rows=[row[:8] for row in rows],
    )
    return _make_streaming_response(
        pdf_buffer,
        media_type=PDF_MEDIA_TYPE,
        filename=_build_filename("expenses_report", "pdf", suffix),
        is_empty=not rows,
    )


@router.get("/reports/bundle/zip", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_financial_bundle_zip(
    start_date: str | None = Query(default=None),
    end_date: str | None = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_owner_manager_or_accountant),
):
    """The five financial reports as ONE zip download.

    The page used to fire five sequential browser downloads for "export
    all", which popup blockers routinely swallow. The bundle reuses the
    exact row/buffer builders behind the single-report endpoints (same
    scopes, same size guards), so the zip can never disagree with the
    individual files. The strategic-growth report is owner/admin-only
   upstream, so it is included only for those roles; everyone else gets
    the remaining four.
    """
    _enforce_export_permission(db, current_user)
    parsed_start = _parse_optional_date(start_date)
    parsed_end = _parse_optional_date(end_date)
    suffix = _report_suffix(parsed_start, parsed_end, "bundle")
    reveal_private = current_user.role in {"owner", "admin"}

    files: list[tuple[str, BytesIO]] = []

    if reveal_private:
        growth_start = parsed_start or (salon_now().date() - timedelta(days=30))
        growth_end = parsed_end or salon_now().date()
        files.append(
            (
                "strategic_growth_report.pdf",
                _strategic_growth_pdf_buffer(db, growth_start, growth_end),
            )
        )

    daily_rows, _ = _revenue_rows(
        db, period="daily", start_date=parsed_start, end_date=parsed_end
    )
    files.append(
        (
            "daily_operations_report.pdf",
            _build_table_pdf(
                title="التقرير اليومي",
                subtitle=f"Daily Report - {suffix}",
                columns=REVENUE_COLUMNS,
                rows=daily_rows,
            ),
        )
    )

    revenue_rows, period_label = _revenue_rows(
        db, period=None, start_date=parsed_start, end_date=parsed_end
    )
    files.append(
        (
            "revenue_report.xlsx",
            _excel_buffer(
                sheet_name="RevenueReport",
                columns=REVENUE_COLUMNS,
                rows=revenue_rows,
            ),
        )
    )

    best_rows, _ = _best_products_rows(
        db, start_date=parsed_start, end_date=parsed_end
    )
    files.append(
        (
            "best_products_report.xlsx",
            _excel_buffer(
                sheet_name="BestProducts",
                columns=BEST_PRODUCTS_COLUMNS,
                rows=best_rows,
            ),
        )
    )

    expense_rows, _ = _expenses_report_rows(
        db,
        start_date=parsed_start,
        end_date=parsed_end,
        reveal_private=reveal_private,
    )
    files.append(
        (
            "expenses_report.xlsx",
            _excel_buffer(
                sheet_name="ExpensesReport",
                columns=EXPENSE_COLUMNS,
                rows=expense_rows,
            ),
        )
    )

    bundle = BytesIO()
    with zipfile.ZipFile(bundle, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for filename, buffer in files:
            buffer.seek(0)
            archive.writestr(filename, buffer.getvalue())
    bundle.seek(0)

    log_activity(
        db,
        user_id=current_user.id,
        action="export",
        entity_type="financial_bundle",
        description=f"تصدير حزمة التقارير المالية ({len(files)} ملفات) — {suffix}",
    )
    return _make_streaming_response(
        bundle,
        media_type="application/zip",
        filename=f"financial_bundle_{suffix}.zip",
        is_empty=False,
    )


@router.get("/invoices/{invoice_id}/pdf", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_invoice_pdf(
    invoice_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    invoice = (
        db.query(Invoice)
        .options(
            joinedload(Invoice.customer),
            joinedload(Invoice.barber),
            joinedload(Invoice.items),
        )
        .filter(Invoice.id == invoice_id)
        .first()
    )
    if not invoice:
        raise HTTPException(status_code=404, detail="الفاتورة غير موجودة")
    
    pdf_path = _ensure_invoice_pdf_path(db, invoice)
    if not pdf_path or not pdf_path.exists():
        raise HTTPException(status_code=404, detail="فشل في إنشاء أو العثور على ملف PDF")
    
    def iterfile():
        with open(pdf_path, mode="rb") as f:
            yield from f

    filename = f"invoice_{invoice.invoice_no}.pdf"
    return StreamingResponse(
        iterfile(),
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-Export-Empty": "0",
        },
    )


def _build_payslip_pdf(record: PayrollRecord) -> BytesIO:
    font_name = ensure_pdf_font()
    output = BytesIO()
    page_width, page_height = A4
    pdf = canvas.Canvas(output, pagesize=A4)

    def draw_header():
        pdf.setFont(font_name, 18)
        pdf.drawRightString(page_width - 20 * mm, page_height - 25 * mm, "كشف مفردات المرتب (Payslip)")
        pdf.setFont(font_name, 10)
        pdf.drawRightString(page_width - 20 * mm, page_height - 32 * mm, f"تاريخ الإصدار: {salon_now().strftime('%Y-%m-%d %H:%M')}")
        pdf.line(15 * mm, page_height - 35 * mm, page_width - 15 * mm, page_height - 35 * mm)

    draw_header()
    y = page_height - 45 * mm

    # Employee Info Box
    pdf.setFont(font_name, 12)
    pdf.drawRightString(page_width - 20 * mm, y, f"اسم الموظف: {record.employee_name_snapshot}")
    pdf.drawRightString(100 * mm, y, f"الفترة: {record.period_month} / {record.period_year}")
    y -= 8 * mm
    pdf.drawRightString(page_width - 20 * mm, y, f"الوظيفة: {record.role_snapshot or 'Staff'}")
    pdf.drawRightString(100 * mm, y, f"حالة الصرف: {'تم الصرف' if record.status == 'paid' else 'قيد الانتظار'}")
    
    y -= 15 * mm
    pdf.line(15 * mm, y, page_width - 15 * mm, y)
    y -= 10 * mm

    # Earnings vs Deductions Table
    pdf.setFont(font_name, 14)
    pdf.drawRightString(page_width - 20 * mm, y, "الاستحقاقات (+)")
    pdf.drawRightString(page_width - 110 * mm, y, "الاستقطاعات (-)")
    y -= 8 * mm
    pdf.setFont(font_name, 11)
    
    start_y = y
    # Earnings
    earnings = [
        ("الراتب الأساسي", record.base_salary),
        ("العمولات", record.commission_amount),
        ("المكافآت والحوافز", record.bonus_amount),
    ]
    for label, amount in earnings:
        pdf.drawRightString(page_width - 25 * mm, y, label)
        pdf.drawString(110 * mm, y, f"{float(amount or 0):,.2f}")
        y -= 7 * mm
    
    y = start_y
    # Deductions
    deductions = [
        ("الخصومات الإدارية", record.deduction_amount),
        ("السلف والمسحوبات", record.advance_amount),
    ]
    for label, amount in deductions:
        pdf.drawRightString(page_width - 115 * mm, y, label)
        pdf.drawString(20 * mm, y, f"{float(amount or 0):,.2f}")
        y -= 7 * mm

    y = min(y, start_y - 30 * mm)
    y -= 10 * mm
    pdf.line(15 * mm, y, page_width - 15 * mm, y)
    y -= 10 * mm
    
    # Net Salary
    pdf.setFont(font_name, 16)
    pdf.drawRightString(page_width - 20 * mm, y, "إجمالي صافي المستحقات:")
    pdf.drawString(20 * mm, y, f"{float(record.net_salary or 0):,.2f} ج.م")
    
    y -= 20 * mm
    pdf.setFont(font_name, 10)
    if record.notes:
        pdf.drawRightString(page_width - 20 * mm, y, f"ملاحظات: {record.notes}")
        y -= 10 * mm

    # Digital signature over the payslip's financial fields (see
    # payroll_service.payslip_signature_info): printed so any copy of this PDF
    # can be verified with POST /payroll/verify-signature — or, in PKI mode,
    # offline against the salon's public key. RSA signatures are long, so
    # they print wrapped across lines under the algorithm label.
    from app.services.payroll_service import payslip_signature_info

    signature_info = payslip_signature_info(record)
    pdf.setFont(font_name, 8)
    pdf.drawCentredString(page_width / 2, 28 * mm, f"رمز التحقق الرقمي ({signature_info['algorithm']}):")
    signature_text = signature_info["signature"]
    sig_y = 24 * mm
    for start in range(0, len(signature_text), 100):
        pdf.drawCentredString(page_width / 2, sig_y, signature_text[start : start + 100])
        sig_y -= 4 * mm
    pdf.setFont(font_name, 9)
    pdf.drawCentredString(page_width / 2, 20 * mm, "تم إنشاء هذا المستند آلياً بواسطة نظام إدارة الصالون")

    pdf.save()
    output.seek(0)
    return output


@router.get("/payroll/{payroll_id}/pdf", dependencies=[Depends(EXPORTS_FILE_LIMIT)])
def export_payroll_pdf(
    payroll_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    record = db.query(PayrollRecord).filter(PayrollRecord.id == payroll_id).first()
    if not record:
        raise HTTPException(status_code=404, detail="سجل الراتب غير موجود")
    # Finance roles download any payslip; everyone else only their own
    # (employee self-service: the linked Employee row must be the record's).
    if str(current_user.role or "").lower() not in ("owner", "admin", "manager", "accountant"):
        own = (
            db.query(Employee.id)
            .filter(
                Employee.user_id == current_user.id,
                Employee.id == record.employee_id,
            )
            .first()
        )
        if own is None:
            raise HTTPException(status_code=403, detail="لا يمكنك تحميل كشف راتب غيرك")
    
    pdf_buffer = _build_payslip_pdf(record)
    
    return _make_streaming_response(
        pdf_buffer,
        media_type=PDF_MEDIA_TYPE,
        filename=_build_filename(f"payslip_{record.employee_name_snapshot}", "pdf", f"{record.period_year}_{record.period_month}"),
    )




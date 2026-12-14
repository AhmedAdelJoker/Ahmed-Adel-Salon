"""Periodic financial report delivery (APScheduler-driven).

Computes a revenue/expense/net summary for the schedule's period and delivers
it as an in-app notification and/or a WhatsApp message.

The numbers come from the same scopes the reports page reads
(`app.services.financial_summary`): no draft or voided invoice counts as
revenue, and only approved expenses count as money out. A scheduled summary
that used its own vocabulary reported a period the screen did not.
"""
import csv
import json
from datetime import datetime, timedelta
from io import StringIO
from pathlib import Path
from typing import Any, Optional

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.business_settings import BusinessSettings
from app.models.expense import Expense
from app.models.invoice import Invoice
from app.models.notification import Notification
from app.models.report_schedule import ReportSchedule
from app.models.user import User
from app.utils.media import get_upload_path
from app.core.clock import salon_day_bounds_utc, utc_now_naive, utc_to_salon_naive
from app.services.financial_summary import (
    EXPENSE_MOVED,
    expense_scope,
    invoice_scope,
)

FREQUENCY_LABELS = {"daily": "يومي", "weekly": "أسبوعي", "monthly": "شهري"}
KEEP_PDFS = int(__import__("os").environ.get("SCHEDULED_PDF_KEEP", "20"))


def period_for_frequency(frequency: str, now: Optional[datetime] = None) -> tuple[datetime, datetime, str]:
    """Resolve (start, end, arabic_label) for a schedule frequency.

    The bounds are the *salon's* calendar days, expressed in the UTC the money
    columns hold — the same window the reports page and the expenses ledger
    filter on. Reading the server's UTC day instead reported a period three
    hours away from the day's own total.
    """
    now = now or utc_now_naive()
    local_today = utc_to_salon_naive(now).date()
    today_start, _ = salon_day_bounds_utc(local_today)
    month_start, _ = salon_day_bounds_utc(local_today.replace(day=1))

    if frequency == "weekly":
        return today_start - timedelta(days=6), now, "آخر 7 أيام"
    if frequency == "monthly":
        return month_start, now, "الشهر الحالي حتى الآن"
    # daily -> yesterday's full salon day (a completed day, not a partial one)
    yesterday = local_today - timedelta(days=1)
    start, end = salon_day_bounds_utc(yesterday)
    return start, end, f"يوم {yesterday.isoformat()}"


def _next_month(moment: datetime) -> datetime:
    """The same wall-clock day next calendar month, clamped to its last day."""
    year = moment.year + (1 if moment.month == 12 else 0)
    month = 1 if moment.month == 12 else moment.month + 1
    last_day = (
        datetime(year + (1 if month == 12 else 0), 1 if month == 12 else month + 1, 1)
        - timedelta(days=1)
    ).day
    return moment.replace(year=year, month=month, day=min(moment.day, last_day))


def compute_next_run(frequency: str, from_dt: Optional[datetime] = None) -> datetime:
    """The next due instant, on the calendar the frequency names.

    "monthly" used to add 30 days, so each firing drifted from the month it
    reported: after a year a monthly schedule fired on the 6th of the next
    month and summarised a period its own owner did not recognise.
    """
    from_dt = from_dt or utc_now_naive()
    if frequency == "weekly":
        return from_dt + timedelta(days=7)
    if frequency == "monthly":
        return _next_month(from_dt)
    return from_dt + timedelta(days=1)


def compute_period_summary(db: Session, start: datetime, end: datetime) -> dict[str, Any]:
    """Revenue, expenses and net for the window, on the shared money scopes."""
    revenue_amount, invoice_count = invoice_scope(
        db.query(func.coalesce(func.sum(Invoice.total_amount), 0), func.count(Invoice.id)),
        start,
        end,
    ).one()
    expense_amount, expense_count = expense_scope(
        db.query(func.coalesce(func.sum(Expense.amount), 0), func.count(Expense.id)),
        utc_to_salon_naive(start).date(),
        utc_to_salon_naive(end).date(),
        status=EXPENSE_MOVED,
    ).one()

    revenue_f = float(revenue_amount or 0)
    expenses_f = float(expense_amount or 0)
    return {
        "revenue": revenue_f,
        "expenses": expenses_f,
        "net": revenue_f - expenses_f,
        "invoice_count": int(invoice_count or 0),
        "expense_count": int(expense_count or 0),
    }


def _fmt_egp(value: float) -> str:
    return f"{value:,.0f} ج.م"


def generate_summary_pdf(
    name: str,
    frequency: str,
    period_label: str,
    summary: dict[str, Any],
    now: Optional[datetime] = None,
) -> tuple[str, str]:
    """Build an Arabic summary PDF, store it under uploads, return (file_path, public_url)."""
    from app.api.v1.endpoints.exports import _build_table_pdf

    now = now or utc_now_naive()
    freq = FREQUENCY_LABELS.get(frequency, frequency)
    pdf_buffer = _build_table_pdf(
        title=f"{name} ({freq})",
        subtitle=f"{period_label} — تم التوليد {now.strftime('%Y-%m-%d %H:%M')}",
        columns=["البند", "القيمة"],
        rows=[
            ["الإيرادات", _fmt_egp(summary["revenue"])],
            ["عدد الفواتير", str(summary["invoice_count"])],
            ["المصروفات", _fmt_egp(summary["expenses"])],
            ["عدد بنود المصروف", str(summary["expense_count"])],
            ["الصافي", _fmt_egp(summary["net"])],
        ],
    )
    out_dir = get_upload_path("scheduled_reports")
    out_dir.mkdir(parents=True, exist_ok=True)
    filename = f"financial_report_{frequency}_{now.strftime('%Y%m%d_%H%M%S')}.pdf"
    file_path = out_dir / filename
    with open(file_path, "wb") as fh:
        fh.write(pdf_buffer.getvalue())
    return str(file_path), f"/uploads/scheduled_reports/{filename}"


def build_summary_message(name: str, frequency: str, period_label: str, summary: dict[str, Any]) -> str:
    freq = FREQUENCY_LABELS.get(frequency, frequency)
    return (
        f"📄 {name} ({freq}) — {period_label}\n"
        f"الإيرادات: {summary['revenue']:,.0f} ج.م ({summary['invoice_count']} فاتورة)\n"
        f"المصروفات: {summary['expenses']:,.0f} ج.م ({summary['expense_count']} بند)\n"
        f"الصافي: {summary['net']:,.0f} ج.م"
    )


def _notify_owners(db: Session, title: str, message: str) -> int:
    owners = (
        db.query(User)
        .filter(User.role.in_(["owner", "admin"]), User.is_active.is_(True))
        .all()
    )
    for owner in owners:
        db.add(Notification(user_id=owner.id, title=title, message=message, is_read=False))
    db.flush()
    return len(owners)


def _deliver_schedule(db, schedule, title, message, pdf_path, pdf_url, pdf_filename):
    """Notification + WhatsApp delivery shared by every schedule type."""
    channels: list[str] = []
    errors: list[str] = []
    if schedule.channel in ("notification", "both"):
        try:
            full_message = f"{message}\nPDF: {pdf_url}" if pdf_url else message
            count = _notify_owners(db, title, full_message)
            channels.append(f"notification:{count}")
        except Exception as exc:
            errors.append(f"notification: {exc}")
    if schedule.channel in ("whatsapp", "both"):
        try:
            from app.services.meta_whatsapp_service import (
                is_meta_whatsapp_configured,
                send_text_message,
                upload_and_send_pdf,
            )

            if not is_meta_whatsapp_configured():
                raise RuntimeError("WhatsApp غير مهيأ — أضف بيانات Meta أولاً")
            settings_row = db.query(BusinessSettings).first()
            phone = schedule.target_phone or (settings_row.shop_whatsapp if settings_row else None)
            if not phone:
                raise RuntimeError("لا يوجد رقم واتساب (لا رقم في الجدولة ولا رقم المحل)")
            if pdf_path:
                upload_and_send_pdf(
                    db,
                    to_phone=phone,
                    pdf_path=pdf_path,
                    filename=pdf_filename,
                    caption=message,
                )
                channels.append("whatsapp:document")
            else:
                send_text_message(
                    db,
                    to_phone=phone,
                    body=message,
                    message_type="scheduled_financial_report",
                )
                channels.append("whatsapp:text")
        except Exception as exc:
            errors.append(f"whatsapp: {exc}")
    return channels, errors


def _int_or_none(value):
    try:
        return int(value) if value is not None and str(value).strip() != "" else None
    except (TypeError, ValueError):
        return None


def _run_payroll_archive_schedule(db: Session, schedule: ReportSchedule, now: datetime) -> dict[str, Any]:
    """Runs a saved payroll-archive export recipe (columns/format/filters)."""
    from app.api.v1.endpoints.exports import (
        PAYROLL_EXPORT_COLUMNS,
        _excel_buffer,
        _parse_export_ids,
        _payroll_rows,
        _query_payroll,
        _resolve_payroll_export_columns,
        _spreadsheet_safe,
    )

    try:
        params = json.loads(schedule.export_params or "{}")
    except (TypeError, ValueError):
        params = {}
    if not isinstance(params, dict):
        params = {}

    column_keys = _resolve_payroll_export_columns(params.get("columns"))
    raw_ids = params.get("ids")
    ids_param = raw_ids if isinstance(raw_ids, str) else (",".join(str(i) for i in raw_ids) if raw_ids else None)
    records = _query_payroll(
        db,
        month=_int_or_none(params.get("month")),
        year=_int_or_none(params.get("year")),
        status=params.get("status") or None,
        employee_id=_int_or_none(params.get("employee_id")),
        start_year=_int_or_none(params.get("start_year")),
        end_year=_int_or_none(params.get("end_year")),
        q=params.get("q") or None,
        ids=_parse_export_ids(ids_param),
        sort=params.get("sort") or None,
    )
    rows = _payroll_rows(records, column_keys)
    labels = [PAYROLL_EXPORT_COLUMNS[key][0] for key in column_keys]

    export_format = "csv" if str(params.get("format") or "excel").lower() == "csv" else "excel"
    out_dir = get_upload_path("scheduled_reports")
    out_dir.mkdir(parents=True, exist_ok=True)
    extension = "csv" if export_format == "csv" else "xlsx"
    filename = f"payroll_archive_{schedule.frequency}_{now.strftime('%Y%m%d_%H%M%S')}.{extension}"
    file_path = out_dir / filename
    if export_format == "csv":
        output = StringIO(newline="")
        output.write("\ufeff")
        writer = csv.writer(output)
        writer.writerow(labels)
        writer.writerows([_spreadsheet_safe(value) for value in row] for row in rows)
        content = output.getvalue().encode("utf-8")
    else:
        content = _excel_buffer(sheet_name="PayrollArchive", columns=labels, rows=rows).getvalue()
    with open(file_path, "wb") as fh:
        fh.write(content)
    pdf_url = f"/uploads/scheduled_reports/{filename}"

    message = f"📄 {schedule.name} — تصدير أرشيف الرواتب ({len(records)} سجل)"
    channels, errors = _deliver_schedule(
        db, schedule, "تصدير أرشيف الرواتب", message, str(file_path), pdf_url, filename
    )

    schedule.last_run_at = now
    schedule.next_run_at = compute_next_run(schedule.frequency, now)
    schedule.last_status = "ok" if not errors or channels else "error"
    schedule.last_summary = message if schedule.last_status == "ok" else "; ".join(errors)
    schedule.last_pdf_url = pdf_url
    db.add(schedule)
    db.commit()
    db.refresh(schedule)
    return {
        "schedule_id": schedule.id,
        "status": schedule.last_status,
        "channels": channels,
        "errors": errors,
        "summary": {"records": len(records)},
        "message": message,
        "pdf_url": pdf_url,
    }


def run_schedule(db: Session, schedule: ReportSchedule) -> dict[str, Any]:
    """Execute one schedule: compute summary + deliver. Returns a result dict."""
    if getattr(schedule, "report_type", "financial_summary") == "payroll_archive":
        return _run_payroll_archive_schedule(db, schedule, utc_now_naive())
    now = utc_now_naive()
    start, end, period_label = period_for_frequency(schedule.frequency, now)
    summary = compute_period_summary(db, start, end)
    message = build_summary_message(schedule.name, schedule.frequency, period_label, summary)
    title = f"التقرير المالي {FREQUENCY_LABELS.get(schedule.frequency, '')}".strip()

    # Generate the PDF attachment (notification/WhatsApp still go out as text if this fails)
    pdf_path: Optional[str] = None
    pdf_url: Optional[str] = None
    pdf_filename = f"financial_report_{schedule.frequency}_{now.strftime('%Y%m%d')}.pdf"
    try:
        pdf_path, pdf_url = generate_summary_pdf(
            schedule.name, schedule.frequency, period_label, summary, now
        )
        schedule.last_pdf_url = pdf_url
    except Exception:
        pdf_path, pdf_url = None, None

    channels, errors = _deliver_schedule(db, schedule, title, message, pdf_path, pdf_url, pdf_filename)

    schedule.last_run_at = now
    schedule.next_run_at = compute_next_run(schedule.frequency, now)
    schedule.last_status = "ok" if not errors or channels else "error"
    if errors and not channels:
        schedule.last_status = "error"
    schedule.last_summary = message if schedule.last_status == "ok" else "; ".join(errors)
    db.add(schedule)
    db.commit()
    db.refresh(schedule)
    return {
        "schedule_id": schedule.id,
        "status": schedule.last_status,
        "channels": channels,
        "errors": errors,
        "summary": summary,
        "message": message,
        "pdf_url": pdf_url,
    }


def run_due_schedules(db: Session) -> list[dict[str, Any]]:
    """Run every active schedule whose next_run_at has passed."""
    now = utc_now_naive()
    due = (
        db.query(ReportSchedule)
        .filter(ReportSchedule.is_active.is_(True), ReportSchedule.next_run_at <= now)
        .all()
    )
    results: list[dict[str, Any]] = []
    for schedule in due:
        try:
            results.append(run_schedule(db, schedule))
        except Exception as exc:
            try:
                schedule.last_run_at = now
                schedule.next_run_at = compute_next_run(schedule.frequency, now)
                schedule.last_status = "error"
                schedule.last_summary = str(exc)
                db.add(schedule)
                db.commit()
            except Exception:
                db.rollback()
            results.append({"schedule_id": schedule.id, "status": "error", "errors": [str(exc)]})
    return results


def cleanup_old_pdfs(keep_n: int = KEEP_PDFS) -> dict[str, Any]:
    """Remove older scheduled-report PDFs, keeping the most recent `keep_n` files."""
    out_dir = get_upload_path("scheduled_reports")
    if not out_dir.exists():
        return {"deleted": 0, "remaining": 0}
    files = sorted(
        [f for f in out_dir.glob("*.pdf")],
        key=lambda f: f.stat().st_mtime,
        reverse=True,
    )
    to_delete = files[keep_n:]
    deleted = 0
    for f in to_delete:
        try:
            f.unlink()
            deleted += 1
        except Exception:
            pass
    return {"deleted": deleted, "remaining": len(files) - deleted, "kept": len(files) - deleted + deleted}
"""Appointment document exports.

Split from the 2000-line appointments router: the daily schedule PDF is a
self-contained read-only document endpoint, so it owns its module and keeps
the CRUD router focused on appointment state.
"""
import io

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session, joinedload, selectinload
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas

from app.api.deps import require_any_staff
from app.db.session import get_db
from app.models.appointment import Appointment
from app.models.appointment_service import AppointmentService
from app.models.user import User
from app.utils.arabic_pdf import fix_arabic, ensure_pdf_font

router = APIRouter(prefix="/appointments", tags=["Appointments"])


def schedule_export_query(db: Session, date, current_user: User):
    """Rows a caller may export for one day, already scoped to their chair."""
    query = (
        db.query(Appointment)
        .options(
            joinedload(Appointment.customer),
            joinedload(Appointment.barber),
            selectinload(Appointment.services).joinedload(AppointmentService.service),
        )
        .filter(Appointment.appointment_date == date)
    )
    # The PDF carries customer names and phones; a barber may only export
    # their own chair's day (APPT-20).
    if getattr(current_user, "role", None) == "barber":
        barber_id = getattr(current_user, "barber_id", None) or getattr(
            current_user, "employee_id", None
        )
        if not barber_id:
            raise HTTPException(
                status_code=403, detail="ليس لديك صلاحية لتصدير جدول المواعيد"
            )
        query = query.filter(Appointment.barber_id == barber_id)
    return query


@router.get("/export/pdf")
def export_schedule_pdf(
    date: str = Query(..., description="Date YYYY-MM-DD"),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_any_staff),
):
    rows = schedule_export_query(db, date, current_user).order_by(
        Appointment.appointment_time.asc()
    ).all()

    buffer = io.BytesIO()
    font_name = ensure_pdf_font()
    pdf = canvas.Canvas(buffer, pagesize=A4)
    page_width, page_height = A4

    pdf.setFont(font_name, 16)
    pdf.drawRightString(
        page_width - 18 * mm, page_height - 20 * mm, fix_arabic("مخطط المواعيد اليومي")
    )
    pdf.setFont(font_name, 10)
    pdf.drawRightString(
        page_width - 18 * mm, page_height - 35 * mm, fix_arabic(f"التاريخ: {date}")
    )

    y = page_height - 60 * mm
    headers = ["الوقت", "اسم العميل", "الهاتف", "الموظف", "الحالة", "ملاحظات"]
    col_x = [
        page_width - 18 * mm,
        page_width - 50 * mm,
        page_width - 95 * mm,
        page_width - 135 * mm,
        page_width - 170 * mm,
        page_width - 200 * mm,
    ]
    pdf.setFont(font_name, 10)
    for h, x in zip(headers, col_x):
        pdf.drawRightString(x, y, fix_arabic(h))
    pdf.line(15 * mm, y - 4 * mm, page_width - 15 * mm, y - 4 * mm)

    status_labels_ar = {
        "WAITING": "قادم",
        "CONFIRMED": "مؤكد",
        "IN_PROGRESS": "قيد التنفيذ",
        "AT_RECEPTION": "عند الاستقبال",
        "AT_CASHIER": "عند الكاشير",
        "DONE": "مكتمل",
        "CANCELLED": "ملغي",
        "NO_SHOW": "لم يحضر",
        "LATE": "متأخر",
    }

    y -= 10 * mm
    for row in rows:
        if y < 40 * mm:
            pdf.showPage()
            pdf.setFont(font_name, 10)
            y = page_height - 40 * mm
        status_label = status_labels_ar.get(
            (row.status or "WAITING").upper(), row.status
        )
        # `customer_name`/`barber_name` are serializer fields, not columns;
        # reading them (or `service_name`/`employee_name`) 500'd on any row.
        # Use the eager-loaded relationships / snapshot fields instead.
        services = ", ".join(
            (
                getattr(s, "service_name_snapshot", None)
                or getattr(s, "service_name", None)
                or (s.service.name if getattr(s, "service", None) else None)
                or "خدمة"
            )
            for s in (row.services or [])
        )[:30]
        customer = row.customer
        barber = row.barber
        values = [
            str(row.appointment_time or ""),
            (
                f"{customer.first_name or ''} {customer.last_name or ''}".strip()
                if customer
                else "—"
            ) or "—",
            (customer.phone if customer else None) or "—",
            ((barber.display_name or barber.full_name) if barber else None) or "—",
            status_label,
            row.notes or services or "—",
        ]
        for v, x in zip(values, col_x):
            pdf.drawRightString(x, y, fix_arabic(str(v)[:28]))
        y -= 7 * mm

    pdf.save()
    buffer.seek(0)
    return StreamingResponse(
        buffer,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="schedule-{date}.pdf"'
        },
    )

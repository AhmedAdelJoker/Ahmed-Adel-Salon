"""Appointment date-range vocabulary.

Shared by the list, the summary and the analytics endpoints so a preset
("tomorrow", "this_week", ...) means the same window everywhere.
"""
from datetime import date, timedelta
from app.core.errors import http_error
from app.models.appointment import Appointment
from app.core.clock import salon_now


def week_bounds(day: date) -> tuple[date, date]:
    """Monday..Sunday calendar week containing `day`.

    "This week" used to mean today..today+7 -- eight days -- so an appointment
    a full week out was counted as this week's. The board's preset now means
    the calendar week, like every report reader assumes.
    """
    start = day - timedelta(days=day.weekday())
    return start, start + timedelta(days=6)


def apply_appointment_date_filter(
    query,
    date_filter: str | None,
    start_date: date | None,
    end_date: date | None,
):
    """One date-range vocabulary shared by the list and the summary.

    The board's presets reached the API as `tomorrow` / `this_week` / `all`,
    but only `today` and `custom` were understood here: the backend returned
    the whole table and the browser filtered it. Presets now resolve against
    the salon clock, and an unknown value is a 422 instead of a silent
    full-table scan.
    """
    today = salon_now().date()
    if date_filter in (None, "", "all"):
        return query
    if date_filter == "today":
        return query.filter(Appointment.appointment_date == today)
    if date_filter == "tomorrow":
        return query.filter(Appointment.appointment_date == today + timedelta(days=1))
    if date_filter == "after_tomorrow":
        return query.filter(Appointment.appointment_date == today + timedelta(days=2))
    if date_filter == "this_week":
        week_start, week_end = week_bounds(today)
        return query.filter(
            Appointment.appointment_date >= week_start,
            Appointment.appointment_date <= week_end,
        )
    if date_filter == "custom":
        if not start_date or not end_date:
            raise http_error(
                422,
                "INVALID_DATE_RANGE",
                "النطاق المخصص يتطلب تاريخ بداية ونهاية.",
            )
        if end_date < start_date:
            raise http_error(
                422,
                "INVALID_DATE_RANGE",
                "تاريخ النهاية يجب أن يكون بعد تاريخ البداية.",
            )
        return query.filter(
            Appointment.appointment_date >= start_date,
            Appointment.appointment_date <= end_date,
        )
    raise http_error(
        422,
        "INVALID_DATE_FILTER",
        f"قيمة تاريخ غير مدعومة: {date_filter}",
    )

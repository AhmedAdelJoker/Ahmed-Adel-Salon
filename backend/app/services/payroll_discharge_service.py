"""Monthly salary discharge — "كشف الاستحقاقات" behind the payroll page.

Every employee gets a line in a discharge sheet for the period they were
entitled to be paid. Departures inside the month are adjusted the Egyptian way
(day-rate proportion of the month), and approve-then-pay keeps the legal shape:
a sheet is `draft` → `approved` → `paid`, so an owner can never pay silently.
"""

from __future__ import annotations

from calendar import monthrange
from datetime import date
from decimal import Decimal
from typing import List, Optional

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.clock import utc_now_naive, utc_to_salon_naive
from app.models.employee import Employee
from app.models.payroll_record import PayrollRecord
from app.models.salary_discharge import SalaryDischarge, SalaryDischargeItem
from app.models.user import User
from app.services import payroll_service

DISCHARGE_STATUSES = ("draft", "approved", "paid", "cancelled")
DISCHARGE_ACTIVE_STATUSES = ("draft", "approved", "paid")


def _money(value) -> Decimal:
    return Decimal(str(value or 0)).quantize(Decimal("0.01"))


def days_in_month(year: int, month: int) -> int:
    return monthrange(year, month)[1]


def _leaving_date(employee: Employee) -> Optional[date]:
    """The salon-local day the employee left, from the archive trail."""
    if employee.archived_at is not None:
        archived = employee.archived_at
        if getattr(archived, "tzinfo", None) is not None:
            return utc_to_salon_naive(archived).date()
        return archived.date()
    if employee.contract_end_date is not None:
        return employee.contract_end_date
    return None


def departure_day(employee: Employee, year: Optional[int] = None, month: Optional[int] = None) -> Optional[int]:
    """When did the employee leave during the month? None for active staff.

    Scoped to a specific period when year/month are given: leaving on the
    12th of March prorates March only — it must never prorate June by the
    same day number, and a leaver generates no discharge line at all for
    months after the one they left in.
    """
    if employee.status != "resigned":
        return None
    leaving = _leaving_date(employee)
    if leaving is None:
        return None
    if year is not None and month is not None and (leaving.year, leaving.month) != (year, month):
        return None
    return leaving.day


def _left_before_period(employee: Employee, year: int, month: int) -> bool:
    """True when a resigned employee had already left before this month."""
    if employee.status != "resigned":
        return False
    leaving = _leaving_date(employee)
    return leaving is not None and leaving < date(year, month, 1)


def get_or_create_period_record(
    db: Session,
    employee: Employee,
    month: int,
    year: int,
) -> PayrollRecord:
    record = (
        db.query(PayrollRecord)
        .filter(
            PayrollRecord.employee_id == employee.id,
            PayrollRecord.period_month == month,
            PayrollRecord.period_year == year,
        )
        .first()
    )
    if record is not None:
        return record
    return PayrollRecord(
        employee_id=employee.id,
        employee_name_snapshot=employee.full_name or employee.display_name or f"Employee #{employee.id}",
        role_snapshot=employee.job_title.upper() if employee.job_title else "STAFF",
        period_month=month,
        period_year=year,
        base_salary=employee.base_salary or 0,
        commission_amount=0,
        bonus_amount=0,
        deduction_amount=0,
        advance_amount=0,
        net_salary=0,
        status="draft",
    )


def _final_amounts(
    base: Decimal,
    commission: Decimal,
    bonus: Decimal,
    deduction: Decimal,
    advance: Decimal,
    *,
    days_worked: int,
    days_in_month: int,
) -> tuple:
    """Egyptian month adjustment: only the days an employee was present."""
    if days_worked and days_worked < days_in_month:
        base = (base * Decimal(days_worked) / Decimal(days_in_month)).quantize(Decimal("0.01"))
    net = base + commission + bonus - deduction - advance
    return max(Decimal("0.00"), _money(base)), _money(commission), _money(bonus), _money(deduction), _money(advance), max(Decimal("0.00"), _money(net))


def _copy_components(record: PayrollRecord, item: SalaryDischargeItem) -> None:
    """Copy a sheet line's breakdown onto the linked payroll record.

    The sheet is the source of truth: the money that leaves the cashbox when
    the sheet is paid must be exactly the net printed on the line. The record
    is what actually gets paid, so it has to carry the same breakdown —
    including `advance_amount`, which is what tells `_settle_covered_advances`
    which advances this payslip settles (otherwise the advance is deducted
    again from the next month).
    """
    record.base_salary = item.base_salary
    record.commission_amount = item.commission_amount
    record.bonus_amount = item.bonus_amount
    record.deduction_amount = item.deduction_amount
    record.advance_amount = item.advance_amount
    record.net_salary = item.net_salary


def build_discharge(
    db: Session,
    month: int,
    year: int,
    employee_ids: Optional[List[int]] = None,
    created_by_id: Optional[int] = None,
) -> SalaryDischarge:
    """Create or regenerate the draft discharge sheet for one month."""
    # A sealed payroll period cannot be rewritten through the discharge API,
    # which creates/updates the same payroll_records as the regular endpoints.
    payroll_service.ensure_payroll_period_open(db, year, month)
    month_days = days_in_month(year, month)
    q = db.query(SalaryDischarge).filter(SalaryDischarge.month == month, SalaryDischarge.year == year)
    existing = q.first()
    if existing is not None and existing.status in ("approved", "paid"):
        raise ValueError("discharge already approved or paid")

    if existing is None:
        existing = SalaryDischarge(month=month, year=year, status="draft")
        db.add(existing)
    else:
        # Regenerating the draft keeps one sheet per month — repeats never
        # create parallel sheets, they refresh the current draft.
        db.query(SalaryDischargeItem).filter(SalaryDischargeItem.discharge_id == existing.id).delete(synchronize_session=False)
    if existing.status == "cancelled":
        # A cancelled sheet is closed: rebuilding starts a fresh draft for the month.
        db.query(SalaryDischargeItem).filter(SalaryDischargeItem.discharge_id == existing.id).delete(synchronize_session=False)
        db.delete(existing)
        db.flush()
        existing = SalaryDischarge(month=month, year=year, status="draft")
        db.add(existing)
    db.flush()
    if created_by_id is not None:
        existing.created_by_id = created_by_id

    if employee_ids is not None:
        employees = db.query(Employee).filter(Employee.id.in_(employee_ids)).order_by(Employee.full_name).all()
    else:
        employees = db.query(Employee).order_by(Employee.full_name).all()

    for employee in employees:
        # A leaver earns no line for months after they left; a resignation
        # inside the month is prorated below, one after it leaves the month
        # untouched.
        if _left_before_period(employee, year, month):
            continue

        record = get_or_create_period_record(db, employee, month, year)
        if record.id is None:
            db.add(record)
            db.flush()

        days_worked = 0
        departure_day_value = departure_day(employee, year, month)
        if departure_day_value and 1 <= departure_day_value <= month_days:
            days_worked = departure_day_value

        # Paid/cancelled records are closed books, and an AUDITED record has
        # been verified by a second person: rebuilding a draft sheet must
        # never silently rewrite any of them.
        if record.status in ("paid", "cancelled", "audited"):
            continue

        calc = payroll_service.calculate_expected_net_salary(db, employee.id, month, year)
        base, commission, bonus, deduction, advance, net = _final_amounts(
            _money(calc.get("earned_base_salary") or calc.get("base_salary") or 0),
            _money(calc.get("commission_amount", 0)),
            _money(calc.get("attendance_bonus", 0) + calc.get("discipline_bonus", 0)),
            _money(
                calc.get("fixed_deductions", 0)
                + calc.get("auto_deduction", 0)
                + calc.get("social_insurance_amount", 0)
                + calc.get("income_tax_amount", 0)
            ),
            _money(calc.get("advance_amount", 0)),
            days_worked=days_worked,
            days_in_month=month_days,
        )

        item = SalaryDischargeItem(
            discharge_id=existing.id,
            payroll_record_id=record.id,
            employee_id=employee.id,
            employee_name_snapshot=record.employee_name_snapshot,
            role_snapshot=record.role_snapshot,
            base_salary=base,
            commission_amount=commission,
            bonus_amount=bonus,
            deduction_amount=deduction,
            advance_amount=advance,
            net_salary=net,
            departure_day=departure_day_value if days_worked else None,
            days_worked_in_month=days_worked,
        )
        db.add(item)
        # The record is what gets paid, so it must hold the same numbers as
        # the line the owner approved — not the zero it was created with and
        # not last month's net.
        _copy_components(record, item)
        record.status = "calculated" if record.status == "draft" else record.status

    db.commit()
    return existing


def _dialect_name(db: Session) -> str:
    dialect = getattr(getattr(db, "bind", None), "dialect", None)
    return getattr(dialect, "name", "") or ""


def _lock_discharge(db: Session, discharge_id: int) -> Optional[SalaryDischarge]:
    query = db.query(SalaryDischarge).filter(SalaryDischarge.id == discharge_id)
    if _dialect_name(db) != "sqlite":
        query = query.with_for_update()
    return query.first()


def approve_discharge(db: Session, discharge: SalaryDischarge, approver: Optional[User] = None) -> SalaryDischarge:
    """Approve the month's discharge, creating payable payslips from items."""
    locked = _lock_discharge(db, discharge.id)
    if locked is not None:
        discharge = locked

    if discharge.status in ("approved", "paid"):
        raise ValueError("discharge is already approved or paid")
    if discharge.status == "cancelled":
        raise ValueError("cannot approve a cancelled discharge")
    # Approve writes `calculated` amounts into payroll_records for the period;
    # honour the period lock just like /calculate, /pay and /audit.
    payroll_service.ensure_payroll_period_open(db, discharge.year, discharge.month)
    # Maker-checker, always: whoever built the sheet must not approve it.
    # A whole month's payout approved by its own builder is one person
    # moving the payroll alone. (Direct service calls pass approver=None
    # in tests/internal flows and skip this check by design.)
    if (
        approver is not None
        and discharge.created_by_id is not None
        and approver.id == discharge.created_by_id
    ):
        raise ValueError("Maker-checker: the discharge creator cannot approve their own discharge")

    for item in discharge.items:
        # The base was ALREADY prorated for the departure day when the sheet
        # was built (`_final_amounts` scales it by days_worked / days_in_month).
        # Prorating it here a second time shrank a leaver's base twice
        # (3000 -> 483.87 -> 78.04), so the approved sheet understated what the
        # employee earned. Approving now only re-derives the net from the
        # line's own components.
        new_net = max(
            Decimal("0.00"),
            _money(item.base_salary)
            + item.commission_amount
            + item.bonus_amount
            - item.deduction_amount
            - item.advance_amount,
        )
        if new_net != item.net_salary:
            item.net_salary = new_net

        record = item.payroll_record
        if record is None or record.status in ("paid", "cancelled", "audited"):
            # An audited record was verified independently after this sheet
            # was built; approving must not demote it back to `calculated`
            # or overwrite the figures that were audited. Payment still uses
            # the approved line amount, so the cashbox stays exact.
            continue

        # The departure-day proration above changed the line, so the record
        # is re-synced from it: the amount paid must equal the net printed on
        # the approved sheet.
        _copy_components(record, item)

        record.status = "calculated"
        record.period_month = discharge.month
        record.period_year = discharge.year
        record.discharge_id = discharge.id

    discharge.status = "approved"
    discharge.approved_by_id = approver.id if approver else None
    discharge.approved_at = utc_now_naive()
    db.commit()
    return discharge


def pay_discharge(
    db: Session,
    discharge: SalaryDischarge,
    *,
    payment_method: Optional[str] = None,
    user: Optional[User] = None,
) -> SalaryDischargePayResult:
    from app.api.v1.endpoints.payroll import _pay_record

    locked = _lock_discharge(db, discharge.id)
    if locked is not None:
        discharge = locked

    if discharge.status == "paid":
        raise ValueError("discharge is already paid")
    if discharge.status != "approved":
        raise ValueError("discharge must be approved before it can be paid")
    # Maker-checker extends to payment: the builder of the sheet never pays
    # it either. The approver (or another owner/admin) settles it.
    if (
        user is not None
        and discharge.created_by_id is not None
        and user.id == discharge.created_by_id
    ):
        raise ValueError("Maker-checker: the discharge creator cannot pay their own discharge")

    payable_items = [
        item
        for item in discharge.items
        if item.payroll_record_id is not None
    ]
    # Lock payroll records in a stable order to serialize with direct pay/bulk pay.
    record_ids = sorted({item.payroll_record_id for item in payable_items if item.payroll_record_id is not None})
    locked_records = {}
    if record_ids:
        q = db.query(PayrollRecord).filter(PayrollRecord.id.in_(record_ids))
        if _dialect_name(db) != "sqlite":
            q = q.with_for_update().order_by(PayrollRecord.id.asc())
        locked_records = {r.id: r for r in q.all()}

    paid_count = 0
    paid_total = Decimal("0.00")
    for item in payable_items:
        record = locked_records.get(item.payroll_record_id) or item.payroll_record
        if record is None:
            continue
        if record.status == "paid":
            continue
        if record.status == "cancelled":
            raise ValueError(f"Payroll record #{record.id} is cancelled and cannot be paid")

        _pay_record(
            db,
            record,
            payment_method=payment_method,
            user_id=user.id if user else None,
            # Pay the line the owner approved ? not the record's net, which
            # can be stale (never calculated, or carried over from another
            # period). The cashbox leaves exactly the printed net.
            amount=item.net_salary,
        )
        paid_count += 1
        paid_total += _money(item.net_salary)

    # Report only what THIS call actually paid. Items already paid earlier
    # (skipped above) must not inflate the outcome of a retry.
    discharge.status = "paid"
    db.commit()
    return {"discharge_id": discharge.id, "paid_count": paid_count, "total_amount": _money(paid_total)}


def cancel_discharge(db: Session, discharge: SalaryDischarge) -> SalaryDischarge:
    locked = _lock_discharge(db, discharge.id)
    if locked is not None:
        discharge = locked
    if discharge.status != "draft":
        raise ValueError("only a draft discharge can be cancelled")
    discharge.status = "cancelled"
    db.commit()
    return discharge


def _item_total(discharge: SalaryDischarge) -> Decimal:
    return sum((_money(item.net_salary) for item in discharge.items), Decimal("0.00"))

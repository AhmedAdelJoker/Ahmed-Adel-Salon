from datetime import datetime, date, timedelta
from decimal import Decimal
from sqlalchemy.orm import Session
from sqlalchemy import func, and_, or_
from typing import Dict, Any

from app.models.employee import Employee
from app.models.employee_presence_log import EmployeePresenceLog, AttendancePenalty
from app.core.clock import salon_now, salon_to_utc_naive, utc_to_salon_naive
from app.services.absence_service import employee_work_days
from app.models.invoice import Invoice
from app.models.invoice_item import InvoiceItem
from app.models.salary_advance import SalaryAdvance
from app.core.employee_rules import SERVICE_PROVIDER_JOB_TITLES
from app.services.financial_policy import get_financial_policy

def calculate_attendance_metrics(
    db: Session, 
    employee_id: int, 
    start_date: datetime, 
    end_date: datetime
) -> Dict[str, Any]:
    employee = db.query(Employee).filter(Employee.id == employee_id).first()
    if not employee:
        return {"error": "Employee not found"}
    
    # Default work days: Mon-Sat (0-5 and 6 is Sun, let's say Sun-Thu are 6,0,1,2,3)
    # Python datetime: Mon=0, Tue=1, Wed=2, Thu=3, Fri=4, Sat=5, Sun=6
    # Most salons in MENA work all days except maybe one day.
    # If not specified, assume 6 days a week (excluding Friday=4)
    # Table-first (single source); JSON only as the legacy fallback.
    work_days = employee_work_days(db, employee)

    # New hires can't be absent before they had a chance to work — the loop
    # starts on the hire date, otherwise their expected days fills up with
    # pre-hire days that would double-count against the absence generator
    # (which already skips pre-hire days).
    if isinstance(employee.hire_date, datetime):
        start_date = max(start_date, datetime.combine(employee.hire_date.date(), datetime.min.time()))
    elif isinstance(employee.hire_date, date):
        start_date = max(start_date, datetime.combine(employee.hire_date, datetime.min.time()))

    expected_days = 0
    actual_days = 0

    current_date = start_date.date()
    target_end_date = end_date.date()
    
    # We only care about days up to today if we are calculating "Expected Net".
    # Salon today, not the server's calendar date: the two disagree for the
    # first hours of the salon's day, which is exactly when payroll runs.
    today = salon_now().date()
    loop_end_date = min(target_end_date, today + timedelta(days=1))
    
    # For full month calculation, we iterate the whole range
    is_full_month = target_end_date > today
    if not is_full_month:
        loop_end_date = target_end_date

    # To avoid many queries, get all logs for this employee in this range.
    # The bounds arrive as salon wall times; the column stores UTC, so both
    # the window and the per-day bucketing are converted — a UTC bucket
    # misplaced early-morning check-ins by a day and moved their attendance
    # credit to the wrong date.
    logs = db.query(EmployeePresenceLog).filter(
        EmployeePresenceLog.employee_id == employee_id,
        EmployeePresenceLog.created_at >= salon_to_utc_naive(start_date),
        EmployeePresenceLog.created_at < salon_to_utc_naive(end_date)
    ).all()

    log_dates = {utc_to_salon_naive(log.created_at).date() for log in logs if log.status == "in"}

    temp_date = current_date
    while temp_date < loop_end_date:
        if temp_date.weekday() in work_days:
            expected_days += 1
            if temp_date in log_dates:
                actual_days += 1
        temp_date += timedelta(days=1)
    
    attendance_percent = (actual_days / expected_days * 100) if expected_days > 0 else 100
    
    return {
        "expected_days": expected_days,
        "actual_days": actual_days,
        "missed_days": expected_days - actual_days,
        "attendance_percent": round(attendance_percent, 2)
    }

def _payroll_statutory_deductions(db: Session, monthly_gross: Decimal) -> tuple[Decimal, Decimal]:
    """(social insurance, income tax) monthly amounts from the OWNER's rules.

    Off unless `payrollTaxEnabled` is set — the engine never invents a
    jurisdiction's brackets. When enabled: social insurance applies the
    employee rate to the gross (capped monthly wage base when configured);
    income tax annualizes (gross − social), applies the configured annual
    brackets progressively, and divides back by 12. Any failure reading the
    policy yields zero rather than a guessed deduction.
    """
    zero = Decimal("0.00")
    if monthly_gross <= 0:
        return zero, zero
    try:
        policy = get_financial_policy(db)
    except Exception:
        return zero, zero
    if not policy.get("payrollTaxEnabled"):
        return zero, zero

    rate = Decimal(str(policy.get("socialInsuranceEmployeeRate") or 0))
    cap = Decimal(str(policy.get("socialInsuranceMonthlyCap") or 0))
    floor_base = Decimal(str(policy.get("socialInsuranceMonthlyMin") or 0))
    social_base = min(monthly_gross, cap) if cap > 0 else monthly_gross
    if floor_base > 0:
        social_base = max(social_base, floor_base)
    social = (social_base * rate / Decimal("100")).quantize(Decimal("0.01"))

    # Annual personal exemption (EGP 20,000 statutory default) comes off the
    # annualized taxable income before the brackets apply.
    exemption = Decimal(str(policy.get("incomeTaxAnnualExemption") or 0))
    annual_taxable = max(Decimal("0"), (monthly_gross - social) * 12 - exemption)
    annual_tax = Decimal("0")
    previous_ceiling = Decimal("0")
    for bracket in policy.get("incomeTaxBrackets") or []:
        if annual_taxable <= previous_ceiling:
            break
        bracket_rate = Decimal(str(bracket.get("rate") or 0)) / Decimal("100")
        up_to = bracket.get("upTo")
        ceiling = Decimal(str(up_to)) if up_to is not None else None
        top = annual_taxable if ceiling is None else min(annual_taxable, ceiling)
        if top > previous_ceiling:
            annual_tax += (top - previous_ceiling) * bracket_rate
        if ceiling is None:
            break
        previous_ceiling = ceiling
    income_tax = (annual_tax / Decimal("12")).quantize(Decimal("0.01"))
    return social, income_tax


def calculate_expected_net_salary(
    db: Session,
    employee_id: int,
    month: int,
    year: int
) -> Dict[str, Any]:
    emp = db.query(Employee).filter(Employee.id == employee_id).first()
    if not emp:
        return {"error": "Employee not found"}
        
    start_date = datetime(year, month, 1)
    if month == 12:
        end_date = datetime(year + 1, 1, 1)
    else:
        end_date = datetime(year, month + 1, 1)
        
    # 1. Commission (All types can earn commission usually)
    commission_amount = Decimal("0.00")
    if emp.job_title in SERVICE_PROVIDER_JOB_TITLES:
        # Every service-providing title earns commission on the invoices
        # attributed to them. Previously only exactly "barber" did, so a
        # colourist or esthetician with a commission rate was silently paid
        # none of it. Attribution is now per line (InvoiceItem.employee_id);
        # lines written before the link keep falling back to Invoice.barber_id.
        # Revenue scope only: drafts never rang up a sale and closed invoices
        # are voids (is_voided is the void flag, matching financial_summary).
        # Counting either paid commission on money the salon never took.
        comm_sum = (
            db.query(func.sum(InvoiceItem.commission_amount))
            .join(Invoice)
            .filter(
                Invoice.is_draft.is_(False),
                Invoice.is_voided.is_(False),
                Invoice.created_at >= start_date,
                Invoice.created_at < end_date,
                or_(
                    InvoiceItem.employee_id == emp.id,
                    and_(
                        InvoiceItem.employee_id.is_(None),
                        Invoice.barber_id == emp.id,
                    ),
                ),
            )
            .scalar()
        )
        commission_amount = Decimal(str(comm_sum or 0))
    elif emp.job_title == "barber_assistant" and emp.receives_commission:
        if emp.assistant_of_barber_id:
            barber_sales = db.query(func.sum(InvoiceItem.total_price)).join(Invoice).filter(
                Invoice.barber_id == emp.assistant_of_barber_id,
                InvoiceItem.service_id.isnot(None),
                Invoice.is_draft.is_(False),
                Invoice.is_voided.is_(False),
                Invoice.created_at >= start_date,
                Invoice.created_at < end_date
            ).scalar()
            if barber_sales:
                rate = Decimal(str(emp.assistant_commission_rate or 0)) / Decimal("100")
                commission_amount = (Decimal(str(barber_sales)) * rate).quantize(Decimal("0.01"))

    # 2. Attendance Metrics
    metrics = calculate_attendance_metrics(db, employee_id, start_date, end_date)
    
    # 3. Logic based on Employment Type
    base_salary = Decimal(str(emp.base_salary or 0))
    bonus = Decimal("0.00")
    discipline_bonus = Decimal("0.00")
    auto_deduction = Decimal("0.00")
    late_penalties = Decimal("0.00")
    absence_count = 0
    
    if emp.employment_type == "temporary":
        # System "اليومية": Salary is daily rate * actual days
        earned_base = base_salary * metrics["actual_days"]
        # No monthly bonuses or auto-deductions for temporary
    else:
        # Full-time or Part-time (Monthly based)
        earned_base = base_salary
        
        # Attendance Bonus
        if metrics["attendance_percent"] >= (emp.bonus_min_attendance_percent or 0):
            bonus = Decimal(str(emp.fixed_bonus or 0))
            
        # Discipline Bonus
        if (emp.discipline_bonus or 0) > 0 and metrics["missed_days"] == 0:
            discipline_bonus = Decimal(str(emp.discipline_bonus))
            
        # Auto Deduction
        if emp.enable_attendance_auto_deduction:
            # Full-day absences now live in `attendance_penalties`
            # (source="absence"), written by `ensure_absence_penalties` at payroll
            # calculation time or via the manual backfill button. Previously both
            # were computed independently and the monitor showed double the
            # deduction as soon as absence penalties existed — both paths now
            # agree: the day-value term is reduced by the absence records that
            # already cover those days.
            absence_count = (
                db.query(func.count(AttendancePenalty.id))
                .filter(
                    AttendancePenalty.employee_id == emp.id,
                    AttendancePenalty.source == "absence",
                    AttendancePenalty.is_excused.is_(False),
                    AttendancePenalty.date >= start_date.date(),
                    AttendancePenalty.date < end_date.date(),
                )
                .scalar()
                or 0
            )
            effective_missed = max(0, int(metrics["missed_days"]) - int(absence_count))

            # (base_salary / 30) * missed_days not yet covered by absence penalties
            day_value = base_salary / Decimal("30")
            auto_deduction = (day_value * effective_missed).quantize(Decimal("0.01"))

            # Late-arrival and FULL-DAY absences raised in the period.
            # Excused penalties are waived and never touch the salary. This is
            # the deduction side of the attendance register: a penalty recorded
            # in /penalties must actually leave the net pay, or the penalties
            # tab is bookkeeping with no consequence.
            penalty_total = (
                db.query(func.sum(AttendancePenalty.penalty_amount))
                .filter(
                    AttendancePenalty.employee_id == emp.id,
                    AttendancePenalty.is_excused.is_(False),
                    AttendancePenalty.date >= start_date.date(),
                    AttendancePenalty.date < end_date.date(),
                )
                .scalar()
            )
            late_penalties = Decimal(str(penalty_total or 0)).quantize(Decimal("0.01"))
            auto_deduction += late_penalties
        else:
            late_penalties = Decimal("0.00")

    # 4. Advances & Fixed Deductions
    # The recoverable balance of each advance is `amount - settled_amount`:
    # a partially settled advance contributes only its remainder, never the
    # part an earlier payslip already took back.
    pending_advances_sum = db.query(
        func.sum(
            SalaryAdvance.amount
            - func.coalesce(SalaryAdvance.settled_amount, 0)
        )
    ).filter(
        SalaryAdvance.employee_id == emp.id,
        SalaryAdvance.is_deducted == False,
        SalaryAdvance.advance_date < end_date
    ).scalar()
    pending_advance_remaining = Decimal(str(pending_advances_sum or 0)).quantize(Decimal("0.01"))
    if pending_advance_remaining < 0:
        pending_advance_remaining = Decimal("0.00")

    fixed_deductions = Decimal(str(emp.default_deductions or 0))

    # A payslip can only recover advances out of what it actually pays: when
    # deductions already exceed the earnings, the excess advance balance is
    # NOT forgiven — it stays pending for a later payslip. Capping the
    # snapshot here is what lets settlement allocate exactly this amount
    # without erasing debt the employee never repaid.
    # Statutory deductions (social insurance + income tax) come off the
    # gross BEFORE advances are capped, so an advance can never be
    # "recovered" out of money the law already took.
    monthly_gross = earned_base + commission_amount + bonus + discipline_bonus
    social_insurance_amount, income_tax_amount = _payroll_statutory_deductions(
        db, monthly_gross
    )
    gross_before_advance = (
        monthly_gross
        - (fixed_deductions + auto_deduction)
        - social_insurance_amount
        - income_tax_amount
    )
    recoverable = gross_before_advance if gross_before_advance > 0 else Decimal("0.00")
    advance_amount = min(pending_advance_remaining, recoverable).quantize(Decimal("0.01"))

    net_salary = gross_before_advance - advance_amount
    
    return {
        "employee_id": employee_id,
        "employee_name": emp.full_name,
        "employment_type": emp.employment_type,
        "base_salary_config": base_salary,
        "earned_base_salary": earned_base,
        "commission_amount": commission_amount,
        "attendance_bonus": bonus,
        "discipline_bonus": discipline_bonus,
        "fixed_deductions": fixed_deductions,
        "auto_deduction": auto_deduction,
        "late_penalties": late_penalties,
        "absence_penalties": absence_count,
        "advance_amount": advance_amount,
        "social_insurance_amount": social_insurance_amount,
        "income_tax_amount": income_tax_amount,
        "pending_advance_remaining": pending_advance_remaining,
        "net_salary": max(Decimal("0.00"), net_salary),
        "metrics": metrics
    }

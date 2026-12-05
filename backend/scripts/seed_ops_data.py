"""Seed the *operating* side of the salon: staff, stock, payroll and shifts.

Why this exists
---------------
`seed_reports_data.py` fills the *sales* ledger — invoices, cash movements,
appointments and expenses — so the two report pages have something to draw.
But five of the six operations pages stay empty without the rest of the
business:

* `/owner/payroll` needs employees with a salary, a commission rate, payroll
  records per month, salary advances and a discharge.
* `/inventory` needs products with quantities and a movement history.
* `/owner/cashbox` needs shifts — the opening/closing cash reconciliation.
* `/owner/employee-reports` needs a staff roster with a *spread* of revenue;
  with the three employees the catalogue seed creates, every figure lands on
  one of them and the ranking says nothing.
* `/owner/daily-summary` needs appointments and invoices for the day.

So this module adds that layer on top of the sales history: it widens the
roster, spreads the existing invoices across it, then writes payroll records
whose commission is derived from those very invoices (the same formula the
backend uses: invoice total x the employee's commission rate), the advances
those payrolls deduct, a discharge for the current month, stock movements,
and one shift per day whose expected closing cash is the sum of that day's
cash movements.

Isolation
---------
The same three guard rails as `seed_reports_data.py`, plus a fourth:

1. ``SALON_TEST_DATA_SEED=1`` must be set — an explicit opt-in.
2. The target must be a SQLite file that is neither the application's own
   database nor the one named in ``backend/.env``.
3. The target must have no payroll records yet — a re-run cannot double them.
4. ``seed_reports_data.py`` must already have run — the commission figures
   are derived from the invoices it wrote.

Usage::

    SALON_TEST_DATA_SEED=1 DATABASE_URL="sqlite:////tmp/reports-e2e.db" \\
        python scripts/seed_ops_data.py
"""

from __future__ import annotations

import os
import random
import sys
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

# --------------------------------------------------------------------------
# Guard rails — checked before anything is imported from `app`.
# --------------------------------------------------------------------------

ALLOW_ENV_KEY = "SALON_TEST_DATA_SEED"


def _fail(message: str) -> None:
    print(f"[seed-ops] REFUSED: {message}")
    raise SystemExit(2)


if os.environ.get(ALLOW_ENV_KEY) != "1":
    _fail(
        f"{ALLOW_ENV_KEY}=1 is required. This script writes synthetic payroll, "
        "stock and shift history and must never run against a real database."
    )

_database_url = os.environ.get("DATABASE_URL", "")
if not _database_url.startswith("sqlite"):
    _fail(f"only sqlite targets are supported, got {_database_url!r}")
if ":memory:" in _database_url or "mode=memory" in _database_url:
    _fail("an in-memory database cannot be inspected afterwards; use a file.")

_target_raw = _database_url.replace("sqlite:///", "").replace("sqlite://", "")
_target = os.path.abspath(_target_raw)

from app.core.paths import get_db_path  # noqa: E402  (after the env guard)

_app_db = os.path.abspath(str(get_db_path()))
if os.path.normcase(_target) == os.path.normcase(_app_db):
    _fail(f"{_target} is the application's own database ({_app_db}).")

_env_file = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), ".env")
if os.path.exists(_env_file):
    with open(_env_file, "r", encoding="utf-8") as handle:
        for line in handle:
            if line.strip().startswith("DATABASE_URL"):
                _env_db = line.split("=", 1)[1].strip().strip('"').strip("'")
                _env_raw = _env_db.replace("sqlite:///", "").replace("sqlite://", "")
                if _env_raw and not _env_raw.startswith(":"):
                    _env_path = os.path.abspath(_env_raw)
                    if os.path.normcase(_env_path) == os.path.normcase(_target):
                        _fail(f"{_target} is the database named in backend/.env.")

# --------------------------------------------------------------------------
# Application imports — safe now that the target has been vetted.
# --------------------------------------------------------------------------

from app.core.clock import salon_timezone  # noqa: E402
import app.db.base  # noqa: E402,F401  (registers every model)
from app.db.base_class import Base  # noqa: E402
from app.db.session import SessionLocal  # noqa: E402
from app.models.cash_transaction import CashTransaction  # noqa: E402
from app.models.employee import Employee  # noqa: E402
from app.models.inventory_log import InventoryLog  # noqa: E402
from app.models.invoice import Invoice  # noqa: E402
from app.models.payroll_record import PayrollRecord  # noqa: E402
from app.models.pos_shift import PosShift  # noqa: E402
from app.models.product import Product  # noqa: E402
from app.models.salary_advance import SalaryAdvance  # noqa: E402
from app.models.salary_discharge import SalaryDischarge, SalaryDischargeItem  # noqa: E402
from app.models.user import User  # noqa: E402

SEED = 20261119
RNG = random.Random(SEED)

#: How many staff the roster should hold. The catalogue seed creates three;
#: a salon with three barbers has no ranking to show and no payroll variety.
STAFF_TARGET = 10

#: (full_name, display_name, job_title, base_salary, commission_rate, bonus)
STAFF_PROFILES = (
    ("يوسف عبد الحميد", "يوسف", "barber", 5200, "0.42", 400),
    ("مروان الشناوي", "مروان", "barber", 4800, "0.38", 350),
    ("سامي فؤاد", "سامي", "barber", 4400, "0.35", 300),
    ("حاتم زكي", "حاتم", "barber", 4200, "0.32", 250),
    ("كريم نبيل", "كريم", "barber_assistant", 2600, "0.12", 150),
    ("إسلام صبري", "إسلام", "barber_assistant", 2500, "0.10", 120),
    ("رامي عادل", "رامي", "barber", 3800, "0.28", 200),
    ("عادل منصور", "عادل", "receptionist", 3000, "0.00", 0),
    ("نهى الجندى", "نهى", "cashier", 3200, "0.00", 0),
    ("طارق مرسي", "طارق", "manager", 6000, "0.15", 500),
)

#: (name, category, unit, cost_price, sell_price, quantity, min_quantity_alert)
PRODUCT_PROFILES = (
    ("شامبو كيراتين 250 مل", "العناية بالشعر", "قطعة", 95.0, 160.0, 48, 12),
    ("بلسم ترميم 200 مل", "العناية بالشعر", "قطعة", 88.0, 150.0, 6, 12),
    ("زيت ذقن 50 مل", "العناية بالذقن", "قطعة", 40.0, 75.0, 30, 8),
    ("كريم حلاقة 100 مل", "العناية بالذقن", "قطعة", 35.0, 65.0, 0, 10),
    ("منشفة معطرة", "مستلزمات", "قطعة", 12.0, 30.0, 120, 40),
    ("قفازات استخدام مرة واحدة", "مستلزمات", "علبة", 60.0, 110.0, 26, 10),
    ("أكياس شرائط تصريف", "مستلزمات", "رزمة", 25.0, 55.0, 18, 8),
    ("شفرات حلاقة", "مستلزمات", "علبة", 70.0, 130.0, 9, 6),
    ("تسريحة بلاستيك", "مستلزمات", "قطعة", 18.0, 45.0, 64, 15),
    ("ماء بارد 1.5 لتر", "مشروبات", "زجاجة", 8.0, 20.0, 210, 60),
    ("عصير برتقال 1 لتر", "مشروبات", "زجاجة", 15.0, 35.0, 42, 24),
    ("قهوة عربية", "مشروبات", "كيس", 45.0, 85.0, 33, 20),
    ("شوكولاتة", "مشروبات", "قطعة", 12.0, 30.0, 75, 30),
    ("باكيت صيانة مقص", "مستلزمات", "قطعة", 30.0, 60.0, 14, 6),
)

#: How the cash movements of a day relate to the shift that closes it.
SHIFT_DAYS = 30


def salon_dt_to_utc(day: date, hour: int, minute: int) -> datetime:
    """A salon wall-clock moment, expressed as the naive UTC the columns hold."""
    tz = salon_timezone()
    local = datetime.combine(day, time(hour=hour, minute=minute), tzinfo=tz)
    return local.astimezone(timezone.utc).replace(tzinfo=None)


def money(value: float | Decimal) -> Decimal:
    return Decimal(str(value)).quantize(Decimal("0.01"))


def _ensure_staff(db) -> list[Employee]:
    """Widen the roster and give every barber a commission rate."""
    employees = db.query(Employee).filter(Employee.status == "active").all()
    have = {e.full_name for e in employees}

    for full_name, display_name, title, salary, rate, bonus in STAFF_PROFILES:
        if full_name in have:
            continue
        if len(employees) >= STAFF_TARGET:
            break
        employee = Employee(
            full_name=full_name,
            display_name=display_name,
            phone_primary=f"010{RNG.randint(10_000_000, 99_999_999)}",
            job_title=title,
            department="الصالون",
            employment_type="full_time",
            hire_date=date.today() - timedelta(days=RNG.randint(120, 900)),
            status="active",
            is_active=True,
            show_in_pos=True,
            show_in_booking=True,
            allow_online_booking=True,
            allow_walk_in_assignment=True,
            base_salary=money(salary),
            commission_rate=Decimal(rate),
            fixed_bonus=money(bonus),
            bonus_min_attendance_percent=Decimal("0.90"),
            enable_attendance_auto_deduction=True,
            discipline_bonus=money(bonus / 2),
            payment_method="cash",
            receives_commission=Decimal(rate) > 0,
        )
        db.add(employee)
        employees.append(employee)

    # The catalogue's own employees keep a rate too, otherwise their payroll
    # row shows a base salary and nothing else.
    for employee in employees:
        if employee.commission_rate is None or employee.commission_rate == 0:
            employee.commission_rate = Decimal("0.30")
            employee.receives_commission = True
        if not employee.base_salary:
            employee.base_salary = money(4000)
        if not employee.hire_date:
            employee.hire_date = date.today() - timedelta(days=400)

    db.flush()
    return employees


def _spread_invoices(db, employees: list[Employee]) -> None:
    """Give the roster a believable spread of revenue.

    Without this every invoice belongs to one of the three catalogue
    employees, the staff ranking degenerates into a single row, and the
    payroll commission has nothing to differentiate.
    """
    barbers = [e for e in employees if e.job_title == "barber"]
    if len(barbers) < 2:
        return

    # A skewed split: two of them carry most of the floor.
    weights = [10, 8, 6, 5, 4, 3, 3, 2][: len(barbers)]
    invoices = db.query(Invoice).filter(Invoice.is_draft.is_(False)).all()
    for invoice in invoices:
        invoice.barber_id = RNG.choices(barbers, weights=weights, k=1)[0].id
    db.flush()


def _seed_products(db) -> list[Product]:
    products = db.query(Product).filter(Product.is_archived.is_(False)).all()
    have = {p.name for p in products}

    for name, category, unit, cost, sell, quantity, alert in PRODUCT_PROFILES:
        if name in have:
            continue
        product = Product(
            name=name,
            description=f"{category} — {name}",
            category=category,
            sku=f"SKU-{RNG.randint(1000, 9999)}",
            quantity=money(quantity),
            unit=unit,
            cost_price=money(cost),
            sell_price=money(sell),
            min_quantity_alert=money(alert),
            is_active=True,
            is_archived=False,
        )
        db.add(product)
        products.append(product)

    db.flush()
    return products


def _seed_inventory_logs(db, products: list[Product]) -> None:
    """A movement history, so the stock page can show where the quantity came from."""
    if db.query(InventoryLog).count() > 0:
        return

    today = datetime.now(salon_timezone()).date()
    first_day = today - timedelta(days=59)
    logs: list[InventoryLog] = []

    for product in products:
        for offset in range(0, 60, RNG.randint(4, 9)):
            day = first_day + timedelta(days=offset)
            kind = RNG.choices(
                population=("purchase", "sale", "adjustment"),
                weights=(3, 6, 1),
            )[0]
            if kind == "purchase":
                change = Decimal(str(RNG.randint(12, 60)))
                note = "شراء — إعادة توريد"
                source_type = "purchase"
            elif kind == "sale":
                change = Decimal(str(-RNG.randint(1, 8)))
                note = "sale — بيع من الصالون"
                source_type = "sale"
            else:
                change = Decimal(str(RNG.choice((-3, -2, 2, 3))))
                note = "adjustment — جرد"
                source_type = "adjustment"
            stamp = salon_dt_to_utc(day, RNG.randint(9, 20), RNG.randint(0, 59))
            logs.append(
                InventoryLog(
                    product_id=product.id,
                    change_amount=change,
                    type=kind,
                    note=note,
                    created_at=stamp,
                    source_type=source_type,
                )
            )

    db.add_all(logs)
    db.flush()
    return None


def _seed_payroll(db, employees: list[Employee], owner: User) -> None:
    """Three months of payroll, the advances they deduct, and this month's discharge."""
    if db.query(PayrollRecord).count() > 0:
        return

    today = datetime.now(salon_timezone()).date()
    months: list[tuple[int, int]] = []
    for back in range(0, 3):
        month = today.month - back
        year = today.year
        while month <= 0:
            month += 12
            year -= 1
        months.append((year, month))

    invoices = db.query(Invoice).filter(Invoice.is_draft.is_(False)).all()
    records: list[PayrollRecord] = []

    for year, month in months:
        for employee in employees:
            if employee.job_title in {"receptionist"}:
                continue
            month_invoices = [
                i
                for i in invoices
                if i.barber_id == employee.id
                and i.created_at
                and (i.created_at.year, i.created_at.month) == (year, month)
            ]
            revenue = sum((money(i.total_amount) for i in month_invoices), Decimal("0.00"))
            rate = Decimal(str(employee.commission_rate or 0))
            commission = money(revenue * rate)
            base = money(employee.base_salary)
            # The month in progress has no bonus yet — the month is not closed.
            is_current = (year, month) == months[0]
            bonus = Decimal("0.00") if is_current else money(employee.fixed_bonus)
            deduction = Decimal("0.00")
            if employee.job_title == "barber" and RNG.random() < 0.3:
                deduction = money(RNG.randint(100, 600))
            advance = Decimal("0.00")
            if employee.job_title == "barber" and RNG.random() < 0.35:
                advance = money(RNG.randint(200, 1200))

            net = money(base + commission + bonus - deduction - advance)

            if month == today.month and year == today.year:
                status = RNG.choices(
                    population=("calculated", "draft", "audited"),
                    weights=(6, 2, 2),
                )[0]
            else:
                status = "paid"

            record = PayrollRecord(
                user_id=owner.id,
                employee_id=employee.id,
                employee_name_snapshot=employee.full_name,
                role_snapshot=employee.job_title,
                period_month=month,
                period_year=year,
                base_salary=base,
                commission_amount=commission,
                bonus_amount=bonus,
                deduction_amount=deduction,
                advance_amount=advance,
                net_salary=net,
                payment_method=employee.payment_method or "cash",
                payment_date=salon_dt_to_utc(today, 12, 0) if status == "paid" else None,
                status=status,
                created_by_id=owner.id,
                created_at=salon_dt_to_utc(today.replace(day=1), 9, 0),
            )
            db.add(record)
            records.append(record)

    db.flush()

    # ---- salary advances --------------------------------------------------
    advances: list[SalaryAdvance] = []
    for employee in employees:
        if employee.job_title not in {"barber", "barber_assistant"}:
            continue
        for _ in range(RNG.randint(0, 2)):
            deducted = RNG.random() < 0.6
            linked = None
            if deducted:
                candidates = [r for r in records if r.employee_id == employee.id]
                if candidates:
                    linked = RNG.choice(candidates)
            advances.append(
                SalaryAdvance(
                    employee_id=employee.id,
                    amount=money(RNG.randint(200, 1500)),
                    description="سلفة نقدية من الصالون",
                    advance_date=salon_dt_to_utc(today - timedelta(days=RNG.randint(5, 50)), 13, 0),
                    is_deducted=deducted,
                    payroll_record_id=linked.id if linked else None,
                    created_by_id=owner.id,
                )
            )
    db.add_all(advances)
    db.flush()

    # ---- this month's discharge ------------------------------------------
    year, month = months[0]
    discharge = SalaryDischarge(
        month=month,
        year=year,
        status="approved",
        created_by_id=owner.id,
        approved_by_id=owner.id,
        approved_at=salon_dt_to_utc(today, 10, 0),
        notes="صرف رواتب الشهر — معتمد",
        created_at=salon_dt_to_utc(today.replace(day=1), 9, 30),
    )
    db.add(discharge)
    db.flush()

    for record in records:
        if (record.period_year, record.period_month) != (year, month):
            continue
        db.add(
            SalaryDischargeItem(
                discharge_id=discharge.id,
                payroll_record_id=record.id,
                employee_id=record.employee_id,
                employee_name_snapshot=record.employee_name_snapshot,
                role_snapshot=record.role_snapshot,
                base_salary=record.base_salary,
                commission_amount=record.commission_amount,
                bonus_amount=record.bonus_amount,
                deduction_amount=record.deduction_amount,
                advance_amount=record.advance_amount,
                net_salary=record.net_salary,
                departure_day=None,
                days_worked_in_month=30,
            )
        )
    db.flush()


def _seed_shifts(db, owner: User) -> None:
    """One closed shift per day, reconciled against that day's cash movements."""
    if db.query(PosShift).count() > 0:
        return

    today = datetime.now(salon_timezone()).date()
    movements = db.query(CashTransaction).all()
    invoices = db.query(Invoice).filter(Invoice.is_draft.is_(False)).all()

    shifts: list[PosShift] = []
    for back in range(1, SHIFT_DAYS + 1):
        day = today - timedelta(days=back)
        day_movements = [m for m in movements if m.transaction_date and m.transaction_date.date() == day]
        day_invoices = [i for i in invoices if i.created_at and i.created_at.date() == day]
        if not day_movements and not day_invoices:
            continue

        opening = money(RNG.choice((500, 750, 1000, 1500)))
        inflow = sum((money(m.amount) for m in day_movements if m.direction == "in"), Decimal("0.00"))
        outflow = sum((money(m.amount) for m in day_movements if m.direction == "out"), Decimal("0.00"))
        expected = money(opening + inflow - outflow)
        # A small variance on some days: a drawer that is not perfectly
        # counted is what the reconciliation panel is for.
        actual = money(expected + money(RNG.choice((-40, -25, -15, 0, 0, 15, 30))))

        shifts.append(
            PosShift(
                user_id=owner.id,
                status="closed",
                opened_at=salon_dt_to_utc(day, 9, 0),
                closed_at=salon_dt_to_utc(day, 22, 0),
                opening_cash=opening,
                actual_closing_cash=actual,
                expected_closing_cash=expected,
                total_sales=money(sum((money(i.total_amount) for i in day_invoices), Decimal("0.00"))),
                invoice_count=len(day_invoices),
                discount_total=money(sum((money(i.discount_amount or 0) for i in day_invoices), Decimal("0.00"))),
                opening_note="فتح الصندوق",
                closing_note="جرد نهاية الوردية",
            )
        )

    db.add_all(shifts)
    db.flush()


def main() -> None:
    db = SessionLocal()
    try:
        if db.query(PayrollRecord).count() > 0:
            _fail("the target database already has payroll records; refusing to add a second history.")
        if db.query(Invoice).count() == 0:
            _fail("no invoices in the target — run seed_reports_data.py first (commissions come from them).")

        users = db.query(User).all()
        if not users:
            _fail("no users — run app/db/seed.py first.")
        owner = users[0]

        employees = _ensure_staff(db)
        print(f"[seed-ops] staff: {len(employees)}")

        _spread_invoices(db, employees)
        print("[seed-ops] invoices spread across the roster")

        products = _seed_products(db)
        print(f"[seed-ops] products: {len(products)}")

        _seed_inventory_logs(db, products)
        print(f"[seed-ops] inventory logs: {db.query(InventoryLog).count()}")

        _seed_payroll(db, employees, owner)
        print(
            f"[seed-ops] payroll records: {db.query(PayrollRecord).count()} "
            f"advances: {db.query(SalaryAdvance).count()} "
            f"discharge items: {db.query(SalaryDischargeItem).count()}"
        )

        _seed_shifts(db, owner)
        print(f"[seed-ops] shifts: {db.query(PosShift).count()}")

        db.commit()
    except SystemExit:
        raise
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


if __name__ == "__main__":
    main()

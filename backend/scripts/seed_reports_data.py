"""Seed a *throwaway* dataset so the operational reports have something to draw.

Why this exists
---------------
`app/db/seed.py` creates the catalogue (staff, services, products, expenses)
but no invoices, no cash movements and no appointments. The operational report
therefore opens on an empty board, and an empty board cannot tell a correct
aggregation from a broken one: a flat line and a zero both look like "no data".

This script fills the gap with a deterministic, statistically-shaped history:
two months of invoices across the catalogue, the matching cash movements, and
a day's worth of appointments per date — enough for the trend, the
comparison window, the service ranking, the staff table and the demand curve
to all say something different.

Isolation
---------
The dataset is worthless if it can land in a real database, so the script
refuses to run unless all three hold:

1. ``SALON_TEST_DATA_SEED=1`` is set — an explicit opt-in, not a default.
2. The target is a SQLite file that is **not** the database the application
   itself would use (``core.paths.get_db_path()``) and **not** the one named in
   ``backend/.env``.
3. The target has no invoices yet — so a re-run cannot double the history.

Usage (against the E2E launcher, which owns its own throwaway file)::

    SALON_TEST_DATA_SEED=1 DATABASE_URL="sqlite:////tmp/reports-e2e.db" \\
        python scripts/seed_reports_data.py

Every row is written in naive UTC, which is what the timestamp columns hold.
The salon's wall-clock hours are converted on the way in, so an invoice raised
at 14:00 Cairo is stored at 11:00 UTC and reads back as 14:00 Cairo.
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
    print(f"[seed-reports] REFUSED: {message}")
    raise SystemExit(2)


if os.environ.get(ALLOW_ENV_KEY) != "1":
    _fail(
        f"{ALLOW_ENV_KEY}=1 is required. This script writes synthetic sales "
        "history and must never run against a real database by accident."
    )

_database_url = os.environ.get("DATABASE_URL", "")
if not _database_url.startswith("sqlite"):
    _fail(f"only sqlite targets are supported, got {_database_url!r}")
if ":memory:" in _database_url or "mode=memory" in _database_url:
    _fail("an in-memory database cannot be inspected afterwards; use a file.")

_target_raw = _database_url.replace("sqlite:///", "").replace("sqlite://", "")
_target = os.path.abspath(_target_raw)

# The application's own database, resolved the way the app resolves it.
from app.core.paths import get_db_path  # noqa: E402  (after the env guard)

_app_db = os.path.abspath(str(get_db_path()))
if os.path.normcase(_target) == os.path.normcase(_app_db):
    _fail(f"{_target} is the application's own database ({_app_db}).")

# The database the developer's .env points at, if there is one.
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
from app.core.pos import normalize_payment_instrument  # noqa: E402
# `app.db.base` imports every model module, which is what registers them with
# SQLAlchemy's mapper registry. Importing the models one by one is not enough:
# `Invoice` declares a relationship to `DiscountApprovalRequest`, and a
# relationship whose target was never imported fails at mapper-configuration
# time with "expression 'DiscountApprovalRequest' failed to locate a name".
import app.db.base  # noqa: E402,F401
from app.db.base_class import Base  # noqa: E402
from app.db.session import SessionLocal  # noqa: E402
from app.models.appointment import Appointment  # noqa: E402
from app.models.cash_transaction import CashTransaction  # noqa: E402
from app.models.customer import Customer  # noqa: E402
from app.models.employee import Employee  # noqa: E402
from app.models.expense import Expense  # noqa: E402
from app.models.invoice import Invoice  # noqa: E402
from app.models.invoice_item import InvoiceItem  # noqa: E402
from app.models.service import Service  # noqa: E402
from app.models.user import User  # noqa: E402

SEED = 20261118
RNG = random.Random(SEED)

#: How many days of history to generate. 75 covers the current month, the
#: comparison window in front of it, and enough shoulder for a 90-day preset.
DAYS = int(os.environ.get("SEED_REPORT_DAYS", "75"))

# Rail spellings as the till offers them. Invoices keep these; cashbox
# movements are normalised to canonical instruments (see the cash entry
# below), because ck_cash_transactions_payment_method only allows those.
PAYMENT_METHODS = ("cash", "cash", "cash", "card", "vodafone_cash", "instapay")

#: (transaction type, label, amount range, how often per day)
EXPENSE_PROFILES = (
    ("supplies", (80, 320), 0.55),
    ("utilities", (120, 480), 0.30),
    ("rent", (2500, 3200), 0.0),  # paid monthly, handled separately
    ("maintenance", (100, 600), 0.18),
)

#: How a cashbox `type` maps onto an `expenses.category`. The two tables are
#: separate ledgers — the cashbox records what moved in the till, the expenses
#: table records what the salon bought — and the financial report reads both,
#: so the seed has to write both or the report cannot be judged.
EXPENSE_CATEGORY = {
    "supplies": "مستلزمات",
    "utilities": "مرافق",
    "rent": "إيجار",
    "maintenance": "صيانة",
}

APPOINTMENT_STATUSES = (
    ("completed", 0.62),
    ("pending", 0.14),
    ("cancelled", 0.12),
    ("no_show", 0.08),
    ("in_progress", 0.04),
)

CUSTOMER_NAMES = (
    ("أحمد", "السيد"), ("محمود", "عبد الله"), ("كريم", "فؤاد"), ("مصطفى", "كمال"),
    ("يوسف", "رجب"), ("عمر", "شريف"), ("حسن", "علي"), ("إبراهيم", "منصور"),
    ("طارق", "زكي"), ("هبة", "فتحي"), ("نور", "سعيد"), ("سلمى", "عادل"),
    ("ريم", "مجد"), ("ولاء", "نبيل"), ("فرح", "صبري"), ("أحمد", "-galal"),
    ("خالد", "سمير"), ("دora", "رجب"), ("سناء", "الشناوي"), ("مي", "عوض"),
    ("yasmin", "قنديل"), ("adam", "مرسي"), ("لبنى", "الغزالي"), ("شريف", "درويش"),
    ("نهى", "الجندي"), ("أحمد", "الغزالي"),
)
# Two ASCII names slipped into the tuple above on purpose would be odd in an
# Arabic salon; normalise them here rather than hand-editing the tuple.
CUSTOMER_NAMES = tuple(
    (first, "جبري" if first == "أحمد" and last == "-galal" else last)
    for first, last in CUSTOMER_NAMES
)

PHONE_PREFIX = "010"


def salon_dt_to_utc(day: date, hour: int, minute: int) -> datetime:
    """A salon wall-clock moment, expressed as the naive UTC the columns hold."""
    tz = salon_timezone()
    local = datetime.combine(day, time(hour=hour, minute=minute), tzinfo=tz)
    return local.astimezone(timezone.utc).replace(tzinfo=None)


def main() -> None:
    db = SessionLocal()
    try:
        if db.query(Invoice).count() > 0:
            _fail("the target database already has invoices; refusing to add a second history.")

        employees = db.query(Employee).filter(Employee.status == "active").all()
        services = db.query(Service).filter(Service.is_active.is_(True)).all()
        users = db.query(User).all()
        if not employees:
            _fail("no active employees — run app/db/seed.py first.")
        if not services:
            _fail("no active services — run app/db/seed.py first.")
        if not users:
            _fail("no users — run app/db/seed.py first.")

        owner = users[0]

        # ---- customers -----------------------------------------------------
        customers: list[Customer] = []
        for index, (first, last) in enumerate(CUSTOMER_NAMES):
            customer = Customer(
                first_name=first,
                last_name=last,
                phone=f"{PHONE_PREFIX}{index:08d}",
                loyalty_points=Decimal(RNG.randint(0, 400)),
                visits_count=RNG.randint(0, 18),
                lifetime_spend=Decimal(RNG.randint(0, 9000)),
                current_tier=RNG.choice(("Bronze", "Silver", "Gold")),
                cancellation_count=RNG.randint(0, 3),
            )
            customers.append(customer)
        db.add_all(customers)
        db.flush()
        print(f"[seed-reports] customers: {len(customers)}")

        # ---- the history ---------------------------------------------------
        today = datetime.now(salon_timezone()).date()
        first_day = today - timedelta(days=DAYS - 1)

        invoices: list[Invoice] = []
        items: list[InvoiceItem] = []
        appointments: list[Appointment] = []
        movements: list[CashTransaction] = []
        expenses: list[Expense] = []

        invoice_seq = 0
        txn_seq = 0
        running_balance = Decimal("0.00")
        used_slots: set[tuple] = set()

        for day_offset in range(DAYS):
            day = first_day + timedelta(days=day_offset)
            weekday = day.weekday()  # 5 = Saturday, 6 = Sunday in this locale
            weekend = weekday in (4, 5)  # Thu/Fri are the busy days here

            # A gentle upward trend, plus a dip in the middle, so the
            # comparison window and the chart have a shape worth looking at.
            trend = 1.0 + (day_offset / DAYS) * 0.45
            if 30 <= day_offset <= 36:
                trend *= 0.55

            base = 7 if weekend else 4
            invoice_count = max(1, int(RNG.gauss(base * trend, 1.6)))

            for _ in range(invoice_count):
                invoice_seq += 1
                hour = RNG.choices(
                    population=[13, 14, 15, 16, 17, 18, 19, 20, 21, 22],
                    weights=[3, 6, 9, 10, 11, 9, 7, 5, 4, 2],
                )[0]
                minute = RNG.randint(0, 59)
                created_at = salon_dt_to_utc(day, hour, minute)

                customer = RNG.choice(customers)
                barber = RNG.choice(employees)
                payment_method = RNG.choice(PAYMENT_METHODS)

                line_count = RNG.choices([1, 2, 3], weights=[6, 3, 1])[0]
                chosen = RNG.sample(services, k=min(line_count, len(services)))

                subtotal = Decimal("0.00")
                commission_total = Decimal("0.00")
                line_rows = []
                for service in chosen:
                    quantity = RNG.choices([1, 2], weights=[9, 1])[0]
                    unit_price = Decimal(str(service.price))
                    total_price = unit_price * quantity
                    rate = Decimal(str(barber.commission_rate or 0))
                    if rate > 1:
                        rate = rate / Decimal("100")
                    commission = (total_price * rate).quantize(Decimal("0.01"))
                    subtotal += total_price
                    commission_total += commission
                    line_rows.append((service, quantity, unit_price, total_price, commission))

                discount = Decimal("0.00")
                if RNG.random() < 0.12:
                    discount = (subtotal * Decimal("0.05")).quantize(Decimal("0.01"))
                total = subtotal - discount

                is_voided = RNG.random() < 0.04
                is_draft = RNG.random() < 0.02

                invoice = Invoice(
                    invoice_no=f"INV-{day.strftime('%Y%m%d')}-{invoice_seq:04d}",
                    customer_id=customer.customer_id,
                    customer_name_snapshot=f"{customer.first_name} {customer.last_name}",
                    barber_id=barber.id,
                    payment_method=payment_method,
                    subtotal_amount=subtotal,
                    discount_amount=discount,
                    tax_rate=Decimal("0"),
                    tax_amount=Decimal("0.00"),
                    total_amount=total,
                    created_by_user_id=owner.id,
                    is_voided=is_voided,
                    is_draft=is_draft,
                    created_at=created_at,
                )
                invoices.append(invoice)
                db.add(invoice)
                db.flush()

                for service, quantity, unit_price, total_price, commission in line_rows:
                    row = InvoiceItem(
                        invoice_id=invoice.id,
                        employee_id=barber.id,
                        service_id=service.id,
                        service_name=service.name_ar or service.name,
                        quantity=quantity,
                        unit_price=unit_price,
                        total_price=total_price,
                        commission_amount=commission,
                    )
                    items.append(row)
                    db.add(row)

                # The cashbox entry that collected it. A voided or drafted
                # invoice never reaches the till, so it never moves money.
                if not is_voided and not is_draft:
                    txn_seq += 1
                    running_balance += total
                    movements.append(
                        CashTransaction(
                            transaction_no=f"TX-{day.strftime('%Y%m%d')}-{txn_seq:05d}",
                            direction="in",
                            type="invoice_payment",
                            amount=total,
                            balance_after=running_balance,
                            # Canonical instrument, exactly as the POS books it:
                            # `vodafone_cash` -> wallet, `instapay` -> bank_transfer.
                            payment_method=normalize_payment_instrument(payment_method).value,
                            reference_type="invoice",
                            reference_id=invoice.id,
                            reference_no=invoice.invoice_no,
                            notes=f"تحصيل فاتورة {invoice.invoice_no}",
                            is_voided=False,
                            transaction_date=created_at,
                            created_at=created_at,
                            created_by_user_id=owner.id,
                            user_id=owner.id,
                            customer_id=customer.customer_id,
                            employee_id=barber.id,
                        )
                    )

                customer.visits_count += 1
                customer.lifetime_spend += total

            # ---- appointments ----------------------------------------------
            appointment_count = max(1, int(invoice_count * RNG.uniform(1.2, 1.8)))
            for _ in range(appointment_count):
                customer = RNG.choice(customers)
                barber = RNG.choice(employees)
                slot_hour = RNG.choices(
                    population=[12, 13, 14, 15, 16, 17, 18, 19, 20, 21],
                    weights=[3, 6, 9, 10, 11, 9, 7, 5, 4, 2],
                )[0]
                slot_minute = RNG.choice([0, 15, 30, 45])
                # A barber cannot hold two appointments in the same slot —
                # `appointments` carries a UNIQUE constraint on
                # (barber_id, appointment_date, appointment_time), so a
                # collision has to be resolved rather than caught.
                slot_key = (barber.id, day, slot_hour, slot_minute)
                if slot_key in used_slots:
                    continue
                used_slots.add(slot_key)
                status = RNG.choices(
                    population=[s for s, _ in APPOINTMENT_STATUSES],
                    weights=[w for _, w in APPOINTMENT_STATUSES],
                )[0]
                appointment = Appointment(
                    customer_id=customer.customer_id,
                    barber_id=barber.id,
                    appointment_date=day,
                    appointment_time=time(hour=slot_hour, minute=slot_minute),
                    status=status,
                    total_estimated_price=Decimal(str(RNG.choice([100, 130, 150, 200, 260]))),
                    total_estimated_duration_minutes=RNG.choice([20, 30, 40, 45, 60]),
                    confirmation_sent=RNG.random() < 0.7,
                    reminder_24h_sent=RNG.random() < 0.5,
                    reminder_2h_sent=RNG.random() < 0.3,
                    converted_to_session=status == "completed",
                    booking_source=RNG.choices(["shop", "online"], weights=[7, 3])[0],
                    created_by_user_id=owner.id,
                )
                appointments.append(appointment)
                db.add(appointment)

            # ---- the day's costs -------------------------------------------
            for tx_type, (low, high), chance in EXPENSE_PROFILES:
                if chance and RNG.random() < chance:
                    txn_seq += 1
                    amount = Decimal(str(RNG.randint(low, high)))
                    running_balance -= amount
                    created_at = salon_dt_to_utc(day, RNG.randint(10, 18), RNG.randint(0, 59))
                    movements.append(
                        CashTransaction(
                            transaction_no=f"TX-{day.strftime('%Y%m%d')}-{txn_seq:05d}",
                            direction="out",
                            type=tx_type,
                            amount=amount,
                            balance_after=running_balance,
                            payment_method=RNG.choice(["cash", "card", "bank_transfer"]),
                            reference_type=tx_type,
                            notes=f"{tx_type} — مصروف تشغيل",
                            is_voided=False,
                            transaction_date=created_at,
                            created_at=created_at,
                            created_by_user_id=owner.id,
                            user_id=owner.id,
                        )
                    )
                    # The same cost in the expenses ledger. `approved` is the
                    # status that means "the money moved", and it is the only
                    # status the financial report counts — so the seed writes
                    # that one, and leaves the pending rows below as the trap.
                    expenses.append(
                        Expense(
                            title=f"{EXPENSE_CATEGORY.get(tx_type, tx_type)} - {day.isoformat()}",
                            amount=float(amount),
                            category=EXPENSE_CATEGORY.get(tx_type, tx_type),
                            description=f"مصروف {tx_type} يوم {day.isoformat()}",
                            payment_method="cash",
                            expense_date=created_at,
                            status="approved",
                            created_by_user_id=owner.id,
                        )
                    )

            # ---- monthly rent ------------------------------------------------
            if day.day == 1:
                txn_seq += 1
                amount = Decimal("4500.00")
                running_balance -= amount
                created_at = salon_dt_to_utc(day, 9, 0)
                movements.append(
                    CashTransaction(
                        transaction_no=f"TX-{day.strftime('%Y%m%d')}-{txn_seq:05d}",
                        direction="out",
                        type="rent",
                        amount=amount,
                        balance_after=running_balance,
                        payment_method="bank_transfer",
                        reference_type="rent",
                        notes="إيجار المحل",
                        is_voided=False,
                        transaction_date=created_at,
                        created_at=created_at,
                        created_by_user_id=owner.id,
                        user_id=owner.id,
                    )
                )
                expenses.append(
                    Expense(
                        title=f"إيجار المحل - {day.strftime('%Y-%m')}",
                        amount=float(amount),
                        category="إيجار",
                        description="إيجار المحل الشهري",
                        payment_method="bank_transfer",
                        expense_date=created_at,
                        status="approved",
                        created_by_user_id=owner.id,
                    )
                )

            db.flush()

        # ---- balance movements: a manual deposit and an opening balance -----
        # These exist precisely so the report has something it MUST exclude.
        # If either shows up in the revenue figure, the exclusion is broken.
        for tx_type, amount, note in (
            ("manual_deposit", Decimal("5000.00"), "إيداع يدوي من المالك"),
            ("opening_balance", Decimal("12000.00"), "رصيد افتتاحي الخزينة"),
        ):
            txn_seq += 1
            running_balance += amount
            created_at = salon_dt_to_utc(first_day, 8, 0)
            movements.append(
                CashTransaction(
                    transaction_no=f"TX-OPEN-{txn_seq:05d}",
                    direction="in",
                    type=tx_type,
                    amount=amount,
                    balance_after=running_balance,
                    payment_method="cash",
                    reference_type=tx_type,
                    notes=note,
                    is_voided=False,
                    transaction_date=created_at,
                    created_at=created_at,
                    created_by_user_id=owner.id,
                    user_id=owner.id,
                )
            )

        # A voided movement: it must be visible in the ledger but excluded from
        # every money total.
        txn_seq += 1
        movements.append(
            CashTransaction(
                transaction_no=f"TX-VOID-{txn_seq:05d}",
                direction="out",
                type="supplies",
                amount=Decimal("340.00"),
                balance_after=running_balance,
                payment_method="cash",
                reference_type="supplies",
                notes="مصروف ملغى",
                is_voided=True,
                void_reason="تم الإلغاء",
                transaction_date=salon_dt_to_utc(today, 12, 0),
                created_at=salon_dt_to_utc(today, 12, 0),
                created_by_user_id=owner.id,
                user_id=owner.id,
            )
        )

        # Pending expenses: submitted but not yet approved, so no money has
        # moved. `/expenses/summary` counts only `approved`, and the report has
        # to agree with it — these rows are the trap that proves it does.
        for offset in range(5):
            day = today - timedelta(days=offset * 3)
            amount = Decimal(str(RNG.randint(150, 900)))
            expenses.append(
                Expense(
                    title=f"فاتورة مستلزمات بانتظار الاعتماد - {day.isoformat()}",
                    amount=float(amount),
                    category="مستلزمات",
                    description="بانتظار مراجعة المحاسب",
                    payment_method="cash",
                    expense_date=salon_dt_to_utc(day, 11, 30),
                    status="pending_audit",
                    created_by_user_id=owner.id,
                )
            )

        db.add_all(movements)
        db.add_all(expenses)
        db.commit()

        voided_invoices = sum(1 for i in invoices if i.is_voided)
        draft_invoices = sum(1 for i in invoices if i.is_draft)
        revenue = sum(
            (i.total_amount for i in invoices if not i.is_voided and not i.is_draft),
            Decimal("0.00"),
        )
        print(
            f"[seed-reports] invoices={len(invoices)} (voided={voided_invoices}, "
            f"drafts={draft_invoices}) items={len(items)}"
        )
        print(f"[seed-reports] cash movements={len(movements)} appointments={len(appointments)}")
        approved = sum(1 for e in expenses if e.status == "approved")
        print(
            f"[seed-reports] expenses={len(expenses)} "
            f"(approved={approved}, pending={len(expenses) - approved})"
        )
        print(f"[seed-reports] active revenue across the window: {revenue}")
        print(f"[seed-reports] window: {first_day} -> {today} ({DAYS} days), seed={SEED}")
    except SystemExit:
        raise
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


if __name__ == "__main__":
    main()

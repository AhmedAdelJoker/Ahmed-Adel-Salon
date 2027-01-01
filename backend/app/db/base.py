from app.db.base_class import Base  # noqa

# Core models
from app.models.user import User  # noqa
from app.models.customer import Customer  # noqa
from app.models.loyalty_ledger import LoyaltyLedgerEntry  # noqa
from app.models.member_account import MemberAccount  # noqa
from app.models.customer_cancellation_log import CustomerCancellationLog  # noqa
from app.models.employee import Employee  # noqa
from app.models.preference import Preference  # noqa
from app.models.notification_log import NotificationLog  # noqa
from app.models.activity_log import ActivityLog  # noqa
from app.models.audit_log_core import AuditLog  # noqa
from app.models.employee_document import EmployeeDocument  # noqa
from app.models.employment_history import EmploymentContract, EmployeeCompensation  # noqa
from app.models.onboarding import EmployeeOnboardingStep  # noqa

# Core business models
from app.models.service import Service  # noqa
from app.models.service_category import ServiceCategory  # noqa
from app.models.offer import Offer  # noqa
from app.models.offer_service import OfferService  # noqa
from app.models.offer_product import OfferProduct  # noqa
from app.models.appointment import Appointment  # noqa
from app.models.appointment_service import AppointmentService  # noqa
from app.models.appointment_status_history import AppointmentStatusHistory  # noqa
from app.models.appointment_tip import AppointmentTip  # noqa
from app.models.invoice import Invoice  # noqa
from app.models.invoice_item import InvoiceItem  # noqa
from app.models.month_closure import MonthClosure  # noqa
# Registers `invoice_counters`, which migration b8e2f3a4c5d6 creates. This
# module is the only thing that populates the `target_metadata` Alembic's
# autogenerate compares against, so a model imported *only* by a router is
# absent from that comparison: the table is in the database and absent from the
# models, which autogenerate reports as a table to DROP. That import was the
# only thing keeping it out, and it was one endpoint away from a migration that
# silently drops the day's invoice numbering.
from app.models.invoice_counter import InvoiceCounter  # noqa
from app.models.walk_in_counter import WalkInCounter  # noqa
from app.models.business_settings import BusinessSettings  # noqa
from app.models.public_site_content import PublicSiteContent  # noqa
from app.models.runtime_setting import RuntimeSetting  # noqa
from app.models.user_session import UserSession  # noqa
from app.models.settings_revision import SettingsRevision  # noqa
from app.models.settings_section import LoyaltyConfig, PrintConfig  # noqa
from app.models.alert_acknowledgement import AlertAcknowledgement  # noqa
from app.models.financial_rule_version import FinancialRuleVersion  # noqa
from app.models.daily_rollup import DailyRollup  # noqa
from app.models.expense import Expense  # noqa
from app.models.expense_category import ExpenseCategory  # noqa
from app.models.expense_budget import ExpenseBudget  # noqa
from app.models.expense_recurring_template import ExpenseRecurringTemplate  # noqa
from app.models.expense_edit_request import ExpenseEditRequest  # noqa
from app.models.approval_event import ApprovalEvent  # noqa
from app.models.saved_view import SavedView  # noqa
from app.models.payroll_record import PayrollRecord  # noqa
from app.models.payroll_period_lock import PayrollPeriodLock  # noqa
from app.models.salary_advance import SalaryAdvance  # noqa
# Same reason as `invoice_counter` and `discount_approval_request` above, and
# the same bug it warns about: `PayrollRecord.discharge_id` is a foreign key
# to `salary_discharges`, and this file is the only thing that populates the
# `target_metadata` Alembic's autogenerate compares against. Without the
# import the table is absent from that comparison while it is present in the
# database, so the next `alembic revision --autogenerate` would emit a
# `drop_table` for `salary_discharges` — and, closer to home, importing this
# module on its own cannot even create the schema
# ("Foreign key associated with column 'payroll_records.discharge_id' could
# not find table 'salary_discharges'"), because `create_all` sorts the tables
# and the target was never registered.
from app.models.salary_discharge import SalaryDischarge, SalaryDischargeItem  # noqa
from app.models.review import Review  # noqa

# Inventory
from app.models.product import Product  # noqa
from app.models.inventory_log import InventoryLog  # noqa
from app.models.service_product import ServiceProduct  # noqa

# Sessions
from app.models.service_session import ServiceSession  # noqa
from app.models.session_product import SessionProduct  # noqa
from app.models.pos_shift import PosShift  # noqa
from app.models.cash_settlement_audit import CashSettlementAudit  # noqa
from app.models.cash_transaction import CashTransaction  # noqa
from app.models.cashbox_account import CashboxAccount  # noqa
from app.models.cashbox_month_closure import CashboxMonthClosure  # noqa
from app.models.cashbox_daily_aggregate import CashboxDailyAggregate  # noqa
from app.models.walk_in_queue import WalkInQueue  # noqa
from app.models.waitlist_entry import WaitlistEntry  # noqa

# Availability / Presence / Notifications
# Phase 2: the legacy `Barber` model and its `app.models.barber` shim are gone.
# Employee is the single source of truth; `Employee.id` is what `barber_id` means.
from app.models.employee_working_hour import EmployeeWorkingHour  # noqa
# employee_time_off dropped (droptimeoff20261): legacy days were drained
# into leave_requests by that migration; the model is gone with the table.
from app.models.employee_presence_log import EmployeePresenceLog  # noqa
from app.models.leave_request import LeaveRequest  # noqa
from app.models.notification import Notification  # noqa
from app.models.report_schedule import ReportSchedule  # noqa

# Supporting / approval models
from app.models.invoice_adjustment_request import InvoiceAdjustmentRequest  # noqa
# Same reason as `invoice_counter` above, and the same bug it warns about:
# `Invoice` declares a relationship to `DiscountApprovalRequest`, and this
# file is the only thing that populates the `target_metadata` Alembic's
# autogenerate compares against. Without the import the model is absent from
# that comparison while its table is present in the database, so the next
# `alembic revision --autogenerate` would emit a `drop_table` for
# `discount_approval_requests` — and, closer to home, importing this module
# on its own could not configure the `Invoice` mapper at all ("expression
# 'DiscountApprovalRequest' failed to locate a name"), because the router
# that imports the model is the only other place it is registered.
from app.models.discount_approval_request import DiscountApprovalRequest  # noqa
from app.models.invoice_payment import InvoicePayment  # noqa
from app.models.seo_page import SeoPage  # noqa
from app.models.revoked_token import RevokedToken  # noqa

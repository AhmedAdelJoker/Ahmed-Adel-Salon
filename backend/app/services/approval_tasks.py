"""Every open approval as one queryable queue.

A real ``approval_tasks`` table would have to be written by every domain on
create and on decide, and any missed write silently hides a request. This
projection gets the same reporting and search surface with no sync at all:
one ``UNION ALL`` over the five source tables, filtered to their open
statuses, exposed as a subquery the API can filter, sort, count and page.

Columns are deliberately comparable across sources:

    kind, source_id     identity (there is no shared table to point at)
    status, created_at  the queue fields every source has
    requester_id        who asked
    amount              money when the source has one, NULL otherwise
    search_ref          the row id as text
    search_entity       invoice number / employee / expense title
    search_actor        requester name
    search_note         reason / description / category

If a materialised table is ever needed (a nightly report snapshot, say),
it can be built from this same select instead of a second definition.
"""

from sqlalchemy import Integer, Numeric, String, cast, func, literal, select, union_all
from sqlalchemy.sql import Subquery

from app.models.discount_approval_request import DiscountApprovalRequest
from app.models.expense import Expense
from app.models.expense_edit_request import ExpenseEditRequest
from app.models.invoice import Invoice
from app.models.invoice_adjustment_request import InvoiceAdjustmentRequest
from app.models.payroll_record import PayrollRecord
from app.models.user import User
from app.services.expense_governance import OPEN_EDIT_STATUSES

_OPEN_DISCOUNT_STATUSES = ("pending", "processing")


def _text(value):
    return cast(value, String)


def _amount(value):
    return cast(value, Numeric(12, 2))


def _no_amount():
    return cast(literal(None), Numeric(12, 2))


def _actor():
    return func.coalesce(User.full_name, User.username, "")


def approval_tasks_subquery() -> Subquery:
    adjustments = (
        select(
            literal("adjustments").label("kind"),
            InvoiceAdjustmentRequest.id.label("source_id"),
            InvoiceAdjustmentRequest.status.label("status"),
            InvoiceAdjustmentRequest.created_at.label("created_at"),
            InvoiceAdjustmentRequest.requested_by_user_id.label("requester_id"),
            _no_amount().label("amount"),
            _text(InvoiceAdjustmentRequest.id).label("search_ref"),
            func.coalesce(Invoice.invoice_no, "").label("search_entity"),
            _actor().label("search_actor"),
            func.coalesce(InvoiceAdjustmentRequest.reason, "").label("search_note"),
        )
        .select_from(InvoiceAdjustmentRequest)
        .outerjoin(Invoice, Invoice.id == InvoiceAdjustmentRequest.invoice_id)
        .outerjoin(User, User.id == InvoiceAdjustmentRequest.requested_by_user_id)
        .where(InvoiceAdjustmentRequest.status == "pending")
    )

    expenses = (
        select(
            literal("expenses").label("kind"),
            Expense.id.label("source_id"),
            Expense.status.label("status"),
            Expense.created_at.label("created_at"),
            Expense.created_by_user_id.label("requester_id"),
            _amount(Expense.amount).label("amount"),
            _text(Expense.id).label("search_ref"),
            func.coalesce(Expense.title, Expense.category, "").label("search_entity"),
            func.coalesce(Expense.recipient_name, "").label("search_actor"),
            func.coalesce(Expense.description, "").label("search_note"),
        )
        .select_from(Expense)
        .where(Expense.status == "pending_audit")
    )

    payroll = (
        select(
            literal("payroll").label("kind"),
            PayrollRecord.id.label("source_id"),
            PayrollRecord.status.label("status"),
            PayrollRecord.created_at.label("created_at"),
            PayrollRecord.created_by_id.label("requester_id"),
            _amount(PayrollRecord.net_salary).label("amount"),
            _text(PayrollRecord.id).label("search_ref"),
            func.coalesce(PayrollRecord.employee_name_snapshot, "").label("search_entity"),
            literal("").label("search_actor"),
            _text(PayrollRecord.period_month).label("search_note"),
        )
        .select_from(PayrollRecord)
        # `calculated` is the only payslip state that awaits an audit
        # decision. `draft` was never computed (auditing it locked figures the
        # calculate step would refuse to recompute afterwards), and audited /
        # paid rows are already decided.
        .where(PayrollRecord.status == "calculated")
    )

    expense_edits = (
        select(
            literal("expenseEdits").label("kind"),
            ExpenseEditRequest.id.label("source_id"),
            ExpenseEditRequest.status.label("status"),
            ExpenseEditRequest.created_at.label("created_at"),
            ExpenseEditRequest.requested_by_user_id.label("requester_id"),
            _no_amount().label("amount"),
            _text(ExpenseEditRequest.id).label("search_ref"),
            func.coalesce(Expense.title, "").label("search_entity"),
            _actor().label("search_actor"),
            func.coalesce(ExpenseEditRequest.reason, "").label("search_note"),
        )
        .select_from(ExpenseEditRequest)
        .outerjoin(Expense, Expense.id == ExpenseEditRequest.expense_id)
        .outerjoin(User, User.id == ExpenseEditRequest.requested_by_user_id)
        .where(ExpenseEditRequest.status.in_(OPEN_EDIT_STATUSES))
    )

    discounts = (
        select(
            literal("discounts").label("kind"),
            DiscountApprovalRequest.id.label("source_id"),
            DiscountApprovalRequest.status.label("status"),
            DiscountApprovalRequest.created_at.label("created_at"),
            DiscountApprovalRequest.requested_by_user_id.label("requester_id"),
            _amount(DiscountApprovalRequest.requested_discount_amount).label("amount"),
            _text(DiscountApprovalRequest.id).label("search_ref"),
            func.coalesce(Invoice.invoice_no, "").label("search_entity"),
            _actor().label("search_actor"),
            func.coalesce(DiscountApprovalRequest.reason, "").label("search_note"),
        )
        .select_from(DiscountApprovalRequest)
        .outerjoin(Invoice, Invoice.id == DiscountApprovalRequest.invoice_id)
        .outerjoin(User, User.id == DiscountApprovalRequest.requested_by_user_id)
        .where(DiscountApprovalRequest.status.in_(_OPEN_DISCOUNT_STATUSES))
    )

    return union_all(adjustments, expenses, payroll, expense_edits, discounts).subquery(
        "approval_tasks"
    )

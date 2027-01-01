"""Shared imports and helpers for the expenses router package.

Every submodule does `from .shared import *`; `__all__` below is the
complete name surface, so a missing name fails at package import time
instead of silently inside a handler.
"""

import calendar
import json
import re
from pathlib import Path
from uuid import uuid4
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Any, Optional

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status, Query, Request, Response
from fastapi.responses import FileResponse
from sqlalchemy import and_, func, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.db.session import get_db
from app.api.deps import require_cashier_manager_owner, require_owner_or_admin, require_owner_manager_or_accountant
from app.models.activity_log import ActivityLog
from app.models.user import User
from app.models.expense import Expense
from app.models.expense_budget import ExpenseBudget
from app.models.expense_recurring_template import ExpenseRecurringTemplate
from app.models.expense_edit_request import ExpenseEditRequest
from app.models.pos_shift import PosShift
from app.models.cash_transaction import CashTransaction
from app.schemas.expense import (
    ExpenseBudgetIn,
    ExpenseBulkDecisionIn,
    ExpenseCreate,
    ExpenseOwnerUpdate,
    ExpenseRead,
    ExpenseRecurringCreate,
    ExpenseRecurringRead,
    ExpenseRecurringUpdate,
    ExpenseSummary,
    ExpenseArchiveResponse,
    ExpenseListResponse,
    ExpenseSummaryResponse,
    ExpenseTrendResponse,
    ExpenseMonthlyAnalyticsResponse,
    ExpensePeriodAnalyticsResponse,
)
from app.services.expense_recurring import (
    generate_due_expenses,
    next_due_date,
    validate_template_values,
)
from app.services.expense_categories import resolve_category_id
from app.services.receipt_text import extract_receipt_text_for_url
from app.utils.expense_labels import expense_label_ar
from app.utils.media import process_image_content, get_upload_path
from app.core.upload_security import assert_safe_destination, validate_image_or_pdf
from app.core.audit import audit_log, audit_log_atomic
from app.services.expense_governance import (
    OPEN_EDIT_STATUSES,
    SELF_APPROVAL_LIMIT,
    apply_expense_values,
    ensure_month_open,
    month_is_approved,
    normalize_expense_values,
    parse_expense_date,
    requires_second_approver,
    snapshot_expense,
)
from app.services.financial_summary import (
    ARCHIVE_SORT_COLUMNS,
    EXPENSE_MOVED,
    as_day,
    expense_budget_status,
    expense_scope,
    money_bounds,
)
from app.crud.core_business import create_cash_transaction, find_existing_cash_transaction
from app.services.financial_policy import get_financial_policy
from app.services.approval_events import record_approval_event
from app.core.clock import (
    salon_month_start_utc as _salon_month_start_utc,
    salon_now,
    salon_year_start_utc as _salon_year_start_utc,
    utc_now,
    utc_to_salon_naive,
)

__all__ = [
    "calendar",
    "json",
    "re",
    "Path",
    "uuid4",
    "date",
    "datetime",
    "timedelta",
    "Decimal",
    "Any",
    "Optional",
    "APIRouter",
    "Depends",
    "File",
    "HTTPException",
    "UploadFile",
    "status",
    "Query",
    "Request",
    "Response",
    "FileResponse",
    "and_",
    "func",
    "or_",
    "IntegrityError",
    "Session",
    "joinedload",
    "get_db",
    "require_cashier_manager_owner",
    "require_owner_or_admin",
    "require_owner_manager_or_accountant",
    "ActivityLog",
    "User",
    "Expense",
    "ExpenseBudget",
    "ExpenseRecurringTemplate",
    "ExpenseEditRequest",
    "PosShift",
    "CashTransaction",
    "ExpenseBudgetIn",
    "ExpenseBulkDecisionIn",
    "ExpenseCreate",
    "ExpenseOwnerUpdate",
    "ExpenseRead",
    "ExpenseRecurringCreate",
    "ExpenseRecurringRead",
    "ExpenseRecurringUpdate",
    "ExpenseSummary",
    "ExpenseArchiveResponse",
    "ExpenseListResponse",
    "ExpenseSummaryResponse",
    "ExpenseTrendResponse",
    "ExpenseMonthlyAnalyticsResponse",
    "ExpensePeriodAnalyticsResponse",
    "generate_due_expenses",
    "next_due_date",
    "validate_template_values",
    "resolve_category_id",
    "extract_receipt_text_for_url",
    "expense_label_ar",
    "process_image_content",
    "get_upload_path",
    "assert_safe_destination",
    "validate_image_or_pdf",
    "audit_log",
    "audit_log_atomic",
    "OPEN_EDIT_STATUSES",
    "SELF_APPROVAL_LIMIT",
    "apply_expense_values",
    "ensure_month_open",
    "month_is_approved",
    "normalize_expense_values",
    "parse_expense_date",
    "requires_second_approver",
    "snapshot_expense",
    "ARCHIVE_SORT_COLUMNS",
    "EXPENSE_MOVED",
    "as_day",
    "expense_budget_status",
    "expense_scope",
    "money_bounds",
    "create_cash_transaction",
    "find_existing_cash_transaction",
    "get_financial_policy",
    "record_approval_event",
    "_salon_month_start_utc",
    "salon_now",
    "_salon_year_start_utc",
    "utc_now",
    "utc_to_salon_naive",
    "_SORTABLE_FIELDS",
    "_is_owner_or_admin",
    "_month_is_approved",
    "_serialize_expense",
    "_requested_month",
]

# UPLOAD_DIR now resolved lazily via get_upload_path("expenses") (SOT §5.2)

# Sort fields the ledger may order by. Anything else is a 400 instead of a
# 500 from getattr()ing something that isn't a column (e.g. "metadata").
_SORTABLE_FIELDS = {
    "id": Expense.id,
    "title": Expense.title,
    "amount": Expense.amount,
    "category": Expense.category,
    "status": Expense.status,
    "payment_method": Expense.payment_method,
    "expense_date": Expense.expense_date,
    "created_at": Expense.created_at,
}


def _is_owner_or_admin(user) -> bool:
    return str(getattr(user, "role", "") or "").strip().lower() in {"owner", "admin"}


def _month_is_approved(db: Session, day: datetime | date | None) -> bool:
    """Approved months are immutable: no create / edit / delete of expenses."""
    return month_is_approved(db, day)


def _serialize_expense(exp, *, reveal_private: bool) -> ExpenseRead:
    """Serialize an Expense ORM object, stripping the owner-only fields.

    `internal_notes` is the owner's private memo attached to a financial
    record; cashiers/accountants/managers must never receive it. Done at the
    serialization boundary so the ORM object itself is never mutated (setting
    `exp.internal_notes = None` would mark the instance dirty and persist the
    NULL on the next flush — silently destroying the note).
    """
    model = ExpenseRead.model_validate(exp)
    if not reveal_private:
        model = model.model_copy(update={"internal_notes": None})
    return model


def _requested_month(value: Optional[str]) -> date:
    """Parse a `YYYY-MM` month param into its first day (shared by the
    analytics endpoints and the budgets summary)."""
    today = salon_now().date()
    if not value:
        return today.replace(day=1)
    try:
        parsed = datetime.strptime(value, "%Y-%m").date()
    except ValueError:
        raise HTTPException(status_code=400, detail="صيغة الشهر يجب أن تكون YYYY-MM")
    if (parsed.year, parsed.month) > (today.year, today.month):
        raise HTTPException(status_code=400, detail="لا يمكن عرض شهر مستقبلي")
    return parsed



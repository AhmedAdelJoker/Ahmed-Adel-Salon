"""Expenses router package.

Split from the former single-file module (1872 lines, 25 routes) into:
- shared:    imports + serialization/governance helpers used everywhere
- ledger:    list/create/update/delete/approve/reject/bulk/upload/history
- archive:   settled-money archive + month buckets
- budgets:   per-category monthly budgets
- recurring: recurring expense templates
- analytics: summary/trend/monthly/period analytics (typed responses)

Route registration order matters: the static one-segment routes mount
before the ledger's ``/{expense_id}`` routes.
"""

from fastapi import APIRouter

from . import analytics, archive, budgets, categories, ledger, recurring
from .shared import _serialize_expense  # noqa: F401  (compat re-export)

router = APIRouter()
# Static one-segment routes first (archive/budgets/recurring/analytics),
# then the ledger, which carries the /expenses prefix itself (its "" routes
# cannot pass through include_router(prefix=...)).
router.include_router(categories.router, prefix="/expenses", tags=["Expenses"])
router.include_router(archive.router, prefix="/expenses", tags=["Expenses"])
router.include_router(budgets.router, prefix="/expenses", tags=["Expenses"])
router.include_router(recurring.router, prefix="/expenses", tags=["Expenses"])
router.include_router(analytics.router, prefix="/expenses", tags=["Expenses"])
router.include_router(ledger.router)

"""Settled-money archive (approved only) and its month buckets.

Routed under /expenses by the package __init__.
"""

from .shared import *  # noqa: F401,F403

router = APIRouter()


@router.get("/archive", response_model=ExpenseArchiveResponse)
def get_expenses_archive(
    start_date: Optional[str] = Query(None),
    end_date: Optional[str] = Query(None),
    category: Optional[str] = Query(None),
    payment_method: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    created_by: Optional[int] = Query(None, ge=1),
    page: int = Query(1, ge=1),
    limit: int = Query(20, ge=1, le=100),
    sort_by: str = Query("date"),
    sort_dir: str = Query("desc"),
    response: Response = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    query = db.query(Expense).options(joinedload(Expense.created_by_user))

    # The archive is settled money, not the journal of decisions. Pending and
    # rejected rows have not moved the cash box and belong only in the ledger.
    query = query.filter(Expense.status == EXPENSE_MOVED)

    # Same window as the main ledger, so an expense can never be in the
    # archive's total and missing from the ledger's table.
    query = expense_scope(
        query,
        as_day(start_date),
        as_day(end_date),
        status=None,
    )

    if category and category != "all":
        query = query.filter(Expense.category == category)

    if payment_method and payment_method != "all":
        query = query.filter(Expense.payment_method == payment_method)

    if created_by is not None:
        query = query.filter(Expense.created_by_user_id == created_by)

    if search:
        search_term = f"%{search}%"
        query = query.filter(
            (Expense.title.ilike(search_term)) | (Expense.description.ilike(search_term))
        )

    total = query.count()
    total_amount = query.with_entities(func.sum(Expense.amount)).scalar() or 0

    # "date" orders by the salon business day (see ARCHIVE_SORT_COLUMNS),
    # the same day `expense_scope` filtered on — not the UTC write moment.
    sort_column = ARCHIVE_SORT_COLUMNS.get(sort_by)
    if sort_column is None or sort_dir not in {"asc", "desc"}:
        raise HTTPException(status_code=400, detail="فرز غير مدعوم")
    direction = sort_column.desc() if sort_dir == "desc" else sort_column.asc()
    id_direction = Expense.id.desc() if sort_dir == "desc" else Expense.id.asc()
    items = (
        query.order_by(direction, id_direction)
        .offset((page - 1) * limit)
        .limit(limit)
        .all()
    )

    # Phase 2: also expose X-Total-Count header for consistency
    if response is not None:
        response.headers["X-Total-Count"] = str(total)
        response.headers["X-Page-Size"] = str(limit)
        response.headers["X-Page"] = str(page)

    reveal_private = _is_owner_or_admin(current_user)
    return {
        "items": [_serialize_expense(e, reveal_private=reveal_private) for e in items],
        "total": total,
        "total_amount": float(total_amount),
    }


@router.get("/archive/months")
def get_expenses_archive_months(
    year: int = Query(..., ge=2000, le=2100),
    created_by: Optional[int] = Query(None, ge=1),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    """Phase 1: the archive month grid in ONE call.

    The grid used to fire twelve `/archive?limit=1` requests (one per
    month, plus a thirteenth for the previous-year comparison) to learn
    each month's count and total. Approved money for a single year is
    bounded salon data, so bucket it server-side — same scope as the
    archive itself (`expense_scope`, approved only, salon business
    day) — and return all twelve buckets plus the previous year total.
    """
    def _year_buckets(target_year: int) -> tuple[list[dict], Decimal]:
        start = date(target_year, 1, 1)
        end = date(target_year, 12, 31)
        query = db.query(Expense.amount, Expense.business_date, Expense.expense_date).filter(
            Expense.status == EXPENSE_MOVED
        )
        query = expense_scope(
            query, start, end, status=None,
        )
        if created_by is not None:
            query = query.filter(Expense.created_by_user_id == created_by)
        buckets: dict[int, dict] = {
            month: {"month": month, "count": 0, "total": Decimal("0")}
            for month in range(1, 13)
        }
        for amount, business_date, expense_date in query.yield_per(1000):
            day = business_date or (utc_to_salon_naive(expense_date).date() if expense_date else None)
            if day is None or day.year != target_year:
                continue
            bucket = buckets[day.month]
            bucket["count"] += 1
            bucket["total"] += Decimal(str(amount or 0))
        months = [
            {
                "month": month,
                "key": f"{target_year}-{month:02d}",
                "count": buckets[month]["count"],
                "total": float(buckets[month]["total"]),
            }
            for month in range(1, 13)
        ]
        return months, sum((Decimal(str(m["total"])) for m in months), Decimal("0"))

    months, year_total = _year_buckets(year)
    _, prev_year_total = _year_buckets(year - 1)
    return {
        "year": year,
        "months": months,
        "total_count": sum(m["count"] for m in months),
        "total_amount": float(year_total),
        "prev_year_total": float(prev_year_total),
    }


# ---------------------------------------------------------------- Phase 3


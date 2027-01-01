"""Short-TTL in-process cache for report payloads.

Reports recompute the same range over and over: the operational page
auto-refreshes every minute, the employee roster pager re-asks for the same
period once per page, and the daily archive re-asks for 90 days. Each
computation fans out into several grouped SQL queries, so a few seconds of
reuse is worth more than any single optimisation inside them.

Design choices, deliberately boring:

* **In-process, per worker.** The deployment is one Uvicorn process (or a
  small number behind a supervisor); a per-process cache with a short TTL
  bounds staleness the same way Redis would, without a new dependency.
  Correctness never depends on the cache: a miss recomputes from the DB.
* **TTL plus write-through invalidation.** Entries expire after their TTL,
  and any commit that touched a money table clears the whole cache (see the
  ORM session listeners below), so a sale shows up in the next report
  instead of waiting out the TTL. Read-only requests never clear anything,
  and `clear()` stays available for tests and manual invalidation.
* **Bounded.** At most `_MAX_ENTRIES` keys; the oldest are evicted first so
  a long-lived process cannot grow this without limit.
* **Values are returned by reference.** Callers must not mutate cached
  payloads. Endpoints that hand the same dict to FastAPI only read it.
"""

from __future__ import annotations

import hashlib
import json
import threading
import time
from typing import Any, Hashable

_MAX_ENTRIES = 512

_lock = threading.Lock()
_entries: dict[Hashable, tuple[float, Any]] = {}


def _evict_expired_locked(now: float) -> None:
    expired = [key for key, (expires_at, _) in _entries.items() if expires_at <= now]
    for key in expired:
        del _entries[key]


def get(key: Hashable) -> Any | None:
    """The cached payload for `key`, or None on miss/expiry."""
    now = time.monotonic()
    with _lock:
        entry = _entries.get(key)
        if entry is None:
            return None
        expires_at, value = entry
        if expires_at <= now:
            del _entries[key]
            return None
        return value


def set(key: Hashable, value: Any, ttl_seconds: float) -> None:
    if ttl_seconds <= 0:
        return
    now = time.monotonic()
    with _lock:
        _evict_expired_locked(now)
        while len(_entries) >= _MAX_ENTRIES:
            oldest = next(iter(_entries))
            del _entries[oldest]
        _entries[key] = (now + ttl_seconds, value)


def clear() -> None:
    with _lock:
        _entries.clear()


def make_key(*parts: Any) -> Hashable:
    """A stable cache key from report parameters (dates, paging, filters)."""
    return tuple(str(part) for part in parts)


# ---------------------------------------------------------------------------
# Write-through invalidation.
#
# TTL alone leaves a report stale after a sale until it expires. Instead of
# sprinkling clear() calls across every money-writing endpoint (each new
# writer would have to remember), watch the ORM Session: after a flush that
# touched a money table, the next successful commit clears the cache. The
# flag lives on the session itself and resets on commit/rollback, so a
# rolled-back sale never clears a still-valid report and a read-only poll
# never touches the cache at all.
# ---------------------------------------------------------------------------

_MONEY_TABLES = frozenset(
    {
        "invoices",
        "invoice_items",
        "invoice_payments",
        "expenses",
        "cash_transactions",
        "payroll_records",
        "salary_advances",
        "salary_discharges",
        "salary_discharge_items",
        "pos_shifts",
        "service_sessions",
        "business_settings",
        # Dashboard aggregates read these too (manager efficiency and pending
        # approvals, barber presence, cashier low-stock + present counts), so
        # a cached dashboard payload must not survive their writes either.
        "appointments",
        "discount_approval_requests",
        "invoice_adjustment_requests",
        "employee_presence_logs",
        "employees",
        "products",
    }
)
_DIRTY_FLAG = "report_cache_money_dirty"


def _after_flush(session, flush_context) -> None:
    # after_flush runs before the session state is updated, so new/dirty/
    # deleted still describe exactly what this flush wrote.
    for collection in (session.new, session.dirty, session.deleted):
        for instance in collection:
            if getattr(instance.__class__, "__tablename__", None) in _MONEY_TABLES:
                session.info[_DIRTY_FLAG] = True
                return


def _after_commit(session) -> None:
    if session.info.pop(_DIRTY_FLAG, False):
        clear()


def _after_rollback(session) -> None:
    session.info.pop(_DIRTY_FLAG, False)


def _register_invalidation_listeners() -> None:
    from sqlalchemy import event
    from sqlalchemy.orm import Session as _OrmSession

    event.listen(_OrmSession, "after_flush", _after_flush)
    event.listen(_OrmSession, "after_commit", _after_commit)
    event.listen(_OrmSession, "after_rollback", _after_rollback)


_register_invalidation_listeners()


def etag_for(payload: Any) -> str:
    """Weak ETag over a JSON-serialisable payload (for If‑None‑Match)."""
    try:
        raw = json.dumps(payload, ensure_ascii=False, sort_keys=True, default=str)
    except (TypeError, ValueError):
        raw = repr(payload)
    digest = hashlib.sha256(raw.encode("utf-8")).hexdigest()[:32]
    return f'W/"{digest}"'
